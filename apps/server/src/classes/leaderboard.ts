import {
    addDays,
    LEADERBOARD_MIN_CARDS,
    LEADERBOARD_TOP_MAX,
    type LeaderboardMetric,
    type LeaderboardView,
    mondayOf,
} from '@quizaroni/shared-types';
import { and, between, eq, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '../db';
import {
    classroom,
    classroomActivity,
    classroomMember,
    classroomStudyset,
    user,
} from '../db/schema';
import { canManage, memberRole } from './classes';

type Reader = Pick<Db, 'select'>;

export type Score = { userId: string; name: string; value: number };

const DAY_MS = 24 * 60 * 60_000;

// Shares a place between equal scores, and names at most half the class (rounded up), so
// the board never shows who is last. A tied group that doesn't fit is only
// counted: naming part of it would be arbitrary.
export function rankBoard(
    scores: Score[],
    viewerId: string
): Pick<LeaderboardView, 'participants' | 'top' | 'tied' | 'you'> {
    const ranked = scores
        .filter((s) => s.value > 0)
        .sort(
            (a, b) =>
                b.value - a.value ||
                a.name.localeCompare(b.name) ||
                (a.userId < b.userId ? -1 : 1)
        );
    const limit = Math.min(LEADERBOARD_TOP_MAX, Math.ceil(ranked.length / 2));
    const placeOf = (value: number) =>
        ranked.findIndex((s) => s.value === value) + 1;

    let tied: LeaderboardView['tied'] = null;
    let shown = ranked.slice(0, limit);
    const last = shown.at(-1);
    if (last && ranked[limit]?.value === last.value) {
        shown = shown.filter((s) => s.value !== last.value);
        tied = {
            place: placeOf(last.value),
            count: ranked.filter((s) => s.value === last.value).length,
            value: last.value,
        };
    }

    const you = ranked.find((s) => s.userId === viewerId);
    return {
        participants: ranked.length,
        top: shown.map(({ userId, name, value }) => ({
            place: placeOf(value),
            name,
            value,
            isYou: userId === viewerId,
        })),
        tied,
        you: you
            ? {
                  place: placeOf(you.value),
                  value: you.value,
                  listed: shown.includes(you),
              }
            : null,
    };
}

// The week holding the viewer's today, wherever they are: their date is
// within a day of the server's UTC date.
export function isCurrentMonday(monday: string, now = new Date()): boolean {
    return [-1, 0, 1].some((offset) => {
        const day = new Date(now.getTime() + offset * DAY_MS);
        return mondayOf(day.toISOString().slice(0, 10)) === monday;
    });
}

function readScores(
    db: Reader,
    classId: string,
    o: { metric: LeaderboardMetric; monday?: string; studysetUUID?: string }
): Score[] {
    const a = classroomActivity;
    const inView = and(
        eq(a.classroomId, classId),
        o.monday
            ? between(a.localDay, o.monday, addDays(o.monday, 6))
            : undefined,
        o.studysetUUID ? eq(a.studysetUUID, o.studysetUUID) : undefined
    );
    // One row per student and day.
    const days = db
        .select({
            userId: a.userId,
            cards: sql<number>`sum(${a.cards})`.as('day_cards'),
            seconds: sql<number>`sum(${a.activeSeconds})`.as('day_seconds'),
        })
        .from(a)
        .where(inView)
        .groupBy(a.userId, a.localDay)
        .as('days');
    // One row per session finished in view. Its cards count from every day.
    const finished = db
        .select({
            userId: a.userId,
            cards: sql<number>`(select sum(s.cards) from ${a} s where s.classroom_id = ${classId} and s.user_id = "classroom_activity"."user_id" and s.session_id = "classroom_activity"."session_id")`.as(
                'session_cards'
            ),
        })
        .from(a)
        .where(and(inView, eq(a.completed, true)))
        .groupBy(a.userId, a.sessionId)
        .as('finished');

    const members = and(
        eq(classroomMember.classroomId, classId),
        eq(classroomMember.role, 'student'),
        isNotNull(classroomMember.leaderboardJoinedAt)
    );
    const base = { userId: user.id, name: user.name };
    if (o.metric === 'sessions') {
        return db
            .select({
                ...base,
                value: sql<number>`sum(${finished.cards} >= ${LEADERBOARD_MIN_CARDS})`,
            })
            .from(classroomMember)
            .innerJoin(user, eq(user.id, classroomMember.userId))
            .innerJoin(finished, eq(finished.userId, classroomMember.userId))
            .where(members)
            .groupBy(user.id)
            .all();
    }
    const value = {
        days: sql<number>`sum(${days.cards} >= ${LEADERBOARD_MIN_CARDS})`,
        // Whole minutes, so equal times on the page share a place.
        time: sql<number>`sum(${days.seconds}) / 60`,
        cards: sql<number>`sum(${days.cards})`,
    }[o.metric];
    return db
        .select({ ...base, value })
        .from(classroomMember)
        .innerJoin(user, eq(user.id, classroomMember.userId))
        .innerJoin(days, eq(days.userId, classroomMember.userId))
        .where(members)
        .groupBy(user.id)
        .all();
}

// Whether the class's board is on and the viewer joined it; null for a
// non-member.
export function leaderboardStatus(
    db: Reader,
    classId: string,
    userId: string
): { enabled: boolean; joined: boolean } | null {
    const row = db
        .select({
            disabledAt: classroom.leaderboardDisabledAt,
            joinedAt: classroomMember.leaderboardJoinedAt,
        })
        .from(classroomMember)
        .innerJoin(classroom, eq(classroom.id, classroomMember.classroomId))
        .where(
            and(
                eq(classroomMember.classroomId, classId),
                eq(classroomMember.userId, userId)
            )
        )
        .get();
    return row
        ? { enabled: row.disabledAt === null, joined: row.joinedAt !== null }
        : null;
}

export function getLeaderboard(
    db: Reader,
    classId: string,
    viewerId: string,
    o: { metric: LeaderboardMetric; monday?: string; studysetUUID?: string }
): LeaderboardView | null {
    const status = leaderboardStatus(db, classId, viewerId);
    if (!status) return null;
    if (!status.enabled) {
        return { ...status, participants: 0, top: [], tied: null, you: null };
    }
    if (o.studysetUUID !== undefined) {
        const shared = db
            .select({ id: classroomStudyset.studysetUUID })
            .from(classroomStudyset)
            .where(
                and(
                    eq(classroomStudyset.classroomId, classId),
                    eq(classroomStudyset.studysetUUID, o.studysetUUID)
                )
            )
            .get();
        if (!shared) return null;
    }
    return { ...status, ...rankBoard(readScores(db, classId, o), viewerId) };
}

const membership = (classId: string, userId: string) =>
    and(
        eq(classroomMember.classroomId, classId),
        eq(classroomMember.userId, userId)
    );

export function joinLeaderboard(
    db: Db,
    classId: string,
    userId: string,
    now = new Date()
): 'ok' | 'not_member' | 'forbidden' | 'archived' | 'off' {
    return db.transaction(
        (tx) => {
            const role = memberRole(tx, classId, userId);
            if (role === null) return 'not_member';
            if (role !== 'student') return 'forbidden';
            const cls = tx
                .select({
                    archivedAt: classroom.archivedAt,
                    disabledAt: classroom.leaderboardDisabledAt,
                })
                .from(classroom)
                .where(eq(classroom.id, classId))
                .get();
            if (cls?.archivedAt) return 'archived';
            if (cls?.disabledAt) return 'off';
            // Joining again keeps the first time, and the score with it.
            tx.update(classroomMember)
                .set({
                    leaderboardJoinedAt: sql`coalesce(${classroomMember.leaderboardJoinedAt}, ${now.getTime()})`,
                })
                .where(membership(classId, userId))
                .run();
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}

// Takes a member off the board and deletes what they studied. Also run when
// their role changes, since only students are ranked.
export function clearLeaderboardEntry(
    tx: Pick<Db, 'update' | 'delete'>,
    classId: string,
    userId: string
): void {
    tx.update(classroomMember)
        .set({ leaderboardJoinedAt: null })
        .where(membership(classId, userId))
        .run();
    tx.delete(classroomActivity)
        .where(
            and(
                eq(classroomActivity.classroomId, classId),
                eq(classroomActivity.userId, userId)
            )
        )
        .run();
}

// Works whatever the class's switch says, so nobody's study is stuck there.
export function leaveLeaderboard(
    db: Db,
    classId: string,
    userId: string
): 'ok' | 'not_member' {
    return db.transaction(
        (tx) => {
            if (memberRole(tx, classId, userId) === null) return 'not_member';
            clearLeaderboardEntry(tx, classId, userId);
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}

// Turning it off keeps scores, so turning it on again brings the board back.
export function setLeaderboardEnabled(
    db: Db,
    classId: string,
    actorId: string,
    enabled: boolean,
    now = new Date()
): 'ok' | 'not_member' | 'forbidden' {
    return db.transaction(
        (tx) => {
            const role = memberRole(tx, classId, actorId);
            if (role === null) return 'not_member';
            if (!canManage(role)) return 'forbidden';
            tx.update(classroom)
                .set({ leaderboardDisabledAt: enabled ? null : now })
                .where(eq(classroom.id, classId))
                .run();
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}
