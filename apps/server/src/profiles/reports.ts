import type {
    ProfileContent,
    ProfileReportReason,
} from '@quizaroni/shared-types';
import { asc, count, desc, eq, inArray, min } from 'drizzle-orm';
import type { Db } from '../db';
import { profileReport, publicProfile, user, userProfile } from '../db/schema';
import { restampAuthor } from '../studysets/store';
import { isPlaceholderEmail } from '../users/placeholder-email';
import { blockUsernames, unblockUsernames } from '../users/usernames';
import { findProfile, type ProfilesMode } from './access';
import { contentOf } from './own';

const LIST_MAX = 200;

export type ProfileReportResult =
    | { status: 'not_found' | 'own_profile' | 'already_reported' }
    | { status: 'created'; firstOpen: boolean; username: string; about: string };

export function createProfileReport(
    db: Db,
    mode: ProfilesMode,
    o: {
        username: string;
        reporterId: string;
        reason: ProfileReportReason;
        details: string | null;
    },
    now = new Date()
): ProfileReportResult {
    return db.transaction(
        (tx): ProfileReportResult => {
            const profile = findProfile(tx, mode, o.username);
            if (!profile) return { status: 'not_found' };
            const { userId, username } = profile;
            const { about } = profile.content;
            if (userId === o.reporterId) return { status: 'own_profile' };
            const open = tx
                .select({ reporterId: profileReport.reporterId })
                .from(profileReport)
                .where(eq(profileReport.userId, userId))
                .limit(1)
                .get();
            const inserted = tx
                .insert(profileReport)
                .values({
                    userId,
                    reporterId: o.reporterId,
                    reason: o.reason,
                    details: o.details,
                    username,
                    about,
                    createdAt: now,
                })
                .onConflictDoNothing()
                .returning({ reporterId: profileReport.reporterId })
                .all();
            return inserted.length === 0
                ? { status: 'already_reported' }
                : { status: 'created', firstOpen: !open, username, about };
        },
        { behavior: 'immediate' }
    );
}

export type ReportedProfileView = {
    /** The account as it is now. */
    user: {
        id: string;
        name: string;
        username: string | null;
        email: string | null;
        isAdmin: boolean;
    };
    /** The profile as it is now, whether or not anyone can open it. */
    profile: ProfileContent & { enabled: boolean; takenDown: boolean };
    /** What the reporters saw, newest first, each version once. */
    reported: { username: string; about: string }[];
    reportCount: number;
    reasons: { reason: ProfileReportReason; count: number }[];
    details: { reason: ProfileReportReason; text: string; createdAt: string }[];
    latestReportedAt: string;
};

// The admin's queue. Like the one for sets, it never says who reported.
export function listReportedProfiles(db: Db): ReportedProfileView[] {
    return db.transaction((tx) => {
        const queue = tx
            .select({ userId: profileReport.userId, reportCount: count() })
            .from(profileReport)
            .groupBy(profileReport.userId)
            .orderBy(desc(count()), asc(min(profileReport.createdAt)))
            .limit(LIST_MAX)
            .all();
        const ids = queue.map((q) => q.userId);
        const people = new Map(
            tx
                .select({
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    username: userProfile.username,
                    content: publicProfile,
                })
                .from(user)
                .leftJoin(userProfile, eq(userProfile.userId, user.id))
                .leftJoin(publicProfile, eq(publicProfile.userId, user.id))
                .where(inArray(user.id, ids))
                .all()
                .map((row) => [row.id, row])
        );
        const reports = Map.groupBy(
            tx
                .select()
                .from(profileReport)
                .where(inArray(profileReport.userId, ids))
                .orderBy(desc(profileReport.createdAt))
                .all(),
            (r) => r.userId
        );
        return queue.flatMap(({ userId, reportCount }) => {
            const person = people.get(userId);
            const own = reports.get(userId);
            const latest = own?.[0];
            if (!person || !own || !latest) return [];
            const reasons = new Map<ProfileReportReason, number>();
            const reported = new Map<
                string,
                ReportedProfileView['reported'][number]
            >();
            for (const { reason, username, about } of own) {
                reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
                const key = JSON.stringify([username, about]);
                if (!reported.has(key)) reported.set(key, { username, about });
            }
            const content = person.content ?? undefined;
            return [
                {
                    user: {
                        id: userId,
                        name: person.name,
                        username: person.username,
                        email: isPlaceholderEmail(person.email)
                            ? null
                            : person.email,
                        isAdmin: person.role === 'admin',
                    },
                    profile: {
                        ...contentOf(content),
                        enabled: content?.enabled ?? false,
                        takenDown: content?.hiddenAt != null,
                    },
                    reported: [...reported.values()],
                    reportCount,
                    reasons: [...reasons]
                        .map(([reason, n]) => ({ reason, count: n }))
                        .sort((a, b) => b.count - a.count),
                    details: own.flatMap((r) =>
                        r.details === null
                            ? []
                            : [
                                  {
                                      reason: r.reason,
                                      text: r.details,
                                      createdAt: r.createdAt.toISOString(),
                                  },
                              ]
                    ),
                    latestReportedAt: latest.createdAt.toISOString(),
                },
            ];
        });
    });
}

/** Closes a profile's reports and returns the usernames they kept. */
function closeReports(tx: Pick<Db, 'delete'>, userId: string): string[] {
    return tx
        .delete(profileReport)
        .where(eq(profileReport.userId, userId))
        .returning({ username: profileReport.username })
        .all()
        .map((row) => row.username);
}

/** True if there were any. */
export const dismissProfileReports = (db: Db, userId: string): boolean =>
    closeReports(db, userId).length > 0;

const personFor = (tx: Pick<Db, 'select'>, userId: string) =>
    tx
        .select({
            email: user.email,
            role: user.role,
            username: userProfile.username,
            hiddenAt: publicProfile.hiddenAt,
            hasProfile: publicProfile.userId,
        })
        .from(user)
        .leftJoin(userProfile, eq(userProfile.userId, user.id))
        .leftJoin(publicProfile, eq(publicProfile.userId, user.id))
        .where(eq(user.id, userId))
        .get();

// Both actions block the name the admin was looking at, so they take it along
// and refuse if it has changed since.
type Target = { userId: string; username: string | null };

// The person keeps using the name, so their sets don't change. Names from the
// reports are blocked too: a rename before this must not get them off.
export function takeDownProfile(
    db: Db,
    o: Target,
    now = new Date()
): 'taken_down' | 'not_found' | 'changed' {
    const { userId } = o;
    return db.transaction(
        (tx) => {
            const person = personFor(tx, userId);
            if (!person?.hasProfile) return 'not_found';
            if (person.username !== o.username) return 'changed';
            blockUsernames(tx, {
                userId,
                current: person.username,
                names: closeReports(tx, userId),
                forGood: false,
                now,
            });
            tx.update(publicProfile)
                .set({ hiddenAt: person.hiddenAt ?? now })
                .where(eq(publicProfile.userId, userId))
                .run();
            return 'taken_down';
        },
        { behavior: 'immediate' }
    );
}

/** Undoes a takedown. False if there was none. */
export function allowProfile(db: Db, userId: string): boolean {
    return db.transaction(
        (tx) => {
            const person = personFor(tx, userId);
            if (!person?.hiddenAt) return false;
            unblockUsernames(tx, userId, person.username);
            tx.update(publicProfile)
                .set({ hiddenAt: null })
                .where(eq(publicProfile.userId, userId))
                .run();
            return true;
        },
        { behavior: 'immediate' }
    );
}

// Their sets go back to Anonymous. The profile is turned off as well, or the
// next name they choose would publish it again.
export function removeUsername(
    db: Db,
    o: Target,
    now = new Date()
): 'removed' | 'not_found' | 'changed' | 'admin' | 'no_email' {
    const { userId } = o;
    return db.transaction(
        (tx) => {
            const person = personFor(tx, userId);
            if (!person) return 'not_found';
            if (person.role === 'admin') return 'admin';
            // The username is their only way to sign in.
            if (isPlaceholderEmail(person.email)) return 'no_email';
            if (person.username !== o.username) return 'changed';
            if (person.username === null) return 'not_found';
            blockUsernames(tx, {
                userId,
                current: person.username,
                names: closeReports(tx, userId),
                forGood: true,
                now,
            });
            tx.update(userProfile)
                .set({ username: null, updatedAt: now })
                .where(eq(userProfile.userId, userId))
                .run();
            tx.update(publicProfile)
                .set({ enabled: false, updatedAt: now })
                .where(eq(publicProfile.userId, userId))
                .run();
            restampAuthor(tx, userId, null);
            return 'removed';
        },
        { behavior: 'immediate' }
    );
}
