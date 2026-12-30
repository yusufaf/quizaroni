import {
    normalizeText,
    type ReportReason,
    truncateText,
} from '@quizaroni/shared-types';
import { and, asc, count, desc, eq, inArray, min } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset, studysetReport, user, userProfile } from '../db/schema';
import { isLinkShared, isListed, OPEN_TO_ANYONE } from '../studysets/gate';
import { openedBy } from '../studysets/share-link';
import { isPlaceholderEmail } from '../users/placeholder-email';

const LIST_MAX = 200;
const TITLE_MAX_CHARS = 200;

export type ReportResult =
    | { status: 'not_found' | 'own_set' | 'already_reported' }
    | {
          status: 'created';
          firstOpen: boolean;
          studysetUUID: string;
          title: string;
      };

export type ReportedSetView = {
    studysetUUID: string;
    title: string;
    /** The stored rule; QZ_PUBLISH being off isn't counted. */
    listed: boolean;
    /** Its share link's token, while the link works; the set may be listed too. */
    shareToken: string | null;
    owner: {
        id: string;
        name: string;
        username: string | null;
        email: string | null;
        /** How many of their sets anyone can open now, listed or by a share link. */
        listedSets: number;
    };
    reportCount: number;
    reasons: { reason: ReportReason; count: number }[];
    details: { reason: ReportReason; text: string; createdAt: string }[];
    latestReportedAt: string;
};

export function createReport(
    db: Db,
    o: {
        /** The set's id or its share link's token. */
        studysetUUID: string;
        reporterId: string;
        reason: ReportReason;
        details: string | null;
    },
    now = new Date()
): ReportResult {
    return db.transaction(
        (tx): ReportResult => {
            const opened = openedBy(o.studysetUUID);
            const set =
                opened &&
                tx
                    .select({
                        studysetUUID: studyset.studysetUUID,
                        ownerId: studyset.ownerId,
                        title: studyset.title,
                    })
                    .from(studyset)
                    .where(opened)
                    .get();
            if (!set) return { status: 'not_found' };
            if (set.ownerId === o.reporterId) return { status: 'own_set' };
            const open = tx
                .select({ reporterId: studysetReport.reporterId })
                .from(studysetReport)
                .where(eq(studysetReport.studysetUUID, set.studysetUUID))
                .limit(1)
                .get();
            const inserted = tx
                .insert(studysetReport)
                .values({
                    ...o,
                    studysetUUID: set.studysetUUID,
                    createdAt: now,
                })
                .onConflictDoNothing()
                .returning({ reporterId: studysetReport.reporterId })
                .all();
            return inserted.length === 0
                ? { status: 'already_reported' }
                : {
                      status: 'created',
                      firstOpen: !open,
                      studysetUUID: set.studysetUUID,
                      title: set.title,
                  };
        },
        { behavior: 'immediate' }
    );
}

// The admin's queue. Reporters are left out on purpose: the view says what was
// reported and why, never by whom.
export function listReportedSets(db: Db): ReportedSetView[] {
    // One transaction, so a takedown from the CLI can't land between the reads.
    return db.transaction((tx) => {
        const queue = tx
            .select({
                studysetUUID: studysetReport.studysetUUID,
                reportCount: count(),
            })
            .from(studysetReport)
            .groupBy(studysetReport.studysetUUID)
            .orderBy(desc(count()), asc(min(studysetReport.createdAt)))
            .limit(LIST_MAX)
            .all();
        const ids = queue.map((q) => q.studysetUUID);
        const sets = new Map(
            tx
                .select({
                    studysetUUID: studyset.studysetUUID,
                    title: studyset.title,
                    isPublic: studyset.isPublic,
                    publishedAt: studyset.publishedAt,
                    hiddenAt: studyset.hiddenAt,
                    shareToken: studyset.shareToken,
                    ownerId: studyset.ownerId,
                    name: user.name,
                    email: user.email,
                    username: userProfile.username,
                })
                .from(studyset)
                .innerJoin(user, eq(user.id, studyset.ownerId))
                .leftJoin(userProfile, eq(userProfile.userId, user.id))
                .where(inArray(studyset.studysetUUID, ids))
                .all()
                .map((s) => [s.studysetUUID, s])
        );
        const ownerIds = new Set([...sets.values()].map((s) => s.ownerId));
        const listedSets = new Map(
            tx
                .select({ ownerId: studyset.ownerId, sets: count() })
                .from(studyset)
                .where(
                    and(
                        inArray(studyset.ownerId, [...ownerIds]),
                        OPEN_TO_ANYONE
                    )
                )
                .groupBy(studyset.ownerId)
                .all()
                .map((o) => [o.ownerId, o.sets])
        );
        const reports = Map.groupBy(
            tx
                .select({
                    studysetUUID: studysetReport.studysetUUID,
                    reason: studysetReport.reason,
                    details: studysetReport.details,
                    createdAt: studysetReport.createdAt,
                })
                .from(studysetReport)
                .where(inArray(studysetReport.studysetUUID, ids))
                .orderBy(desc(studysetReport.createdAt))
                .all(),
            (r) => r.studysetUUID
        );
        return queue.flatMap(({ studysetUUID, reportCount }) => {
            const set = sets.get(studysetUUID);
            const own = reports.get(studysetUUID);
            const latest = own?.[0];
            if (!set || !own || !latest) return [];
            const reasons = new Map<ReportReason, number>();
            for (const { reason } of own) {
                reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
            }
            return [
                {
                    studysetUUID,
                    title: truncateText(
                        normalizeText(set.title),
                        TITLE_MAX_CHARS
                    ),
                    listed: isListed(set),
                    shareToken: isLinkShared(set) ? set.shareToken : null,
                    owner: {
                        id: set.ownerId,
                        name: set.name,
                        username: set.username,
                        email: isPlaceholderEmail(set.email) ? null : set.email,
                        listedSets: listedSets.get(set.ownerId) ?? 0,
                    },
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

/** Closes a set's reports. True if it had any. */
export function deleteReports(
    conn: Pick<Db, 'delete'>,
    studysetUUID: string
): boolean {
    const removed = conn
        .delete(studysetReport)
        .where(eq(studysetReport.studysetUUID, studysetUUID))
        .returning({ studysetUUID: studysetReport.studysetUUID })
        .all();
    return removed.length > 0;
}
