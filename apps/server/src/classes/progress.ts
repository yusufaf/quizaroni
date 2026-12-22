import {
    and,
    asc,
    desc,
    eq,
    inArray,
    type InferSelectModel,
    sql,
} from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db';
import {
    classroomAssignment,
    classroomMember,
    classroomStudyset,
    studyAttempt,
    studyset,
    studySession,
    user,
} from '../db/schema';
import { isStudysetUUID } from '../studysets/updates';
import { isPlaceholderEmail } from '../users/placeholder-email';
import { type ClassAssignmentView, getAssignmentView } from './assignments';
import { canManage, memberRole } from './classes';
import {
    ATTEMPT_PROMPT_MAX,
    type AnswerBatchResult,
    type AnswerRejectReason,
    type AnswerRowResults,
    DEFAULT_ASSIGNMENT_SETTINGS,
    normalizeText,
    resolveAssignmentSettings,
    truncateText,
} from '@quizaroni/shared-types';

// Per student per assignment: bounds one student's rows and the teacher
// page's load.
export const SESSIONS_PER_ASSIGNMENT_MAX = 500;
export const ATTEMPTS_PER_ASSIGNMENT_MAX = 20_000;
// An idle open tab doesn't count as study time past this.
export const IDLE_GAP_CAP_MS = 5 * 60_000;
export const MISSED_CARDS_MAX = 10;
export const STUDY_MODES = [
    'flashcards',
    'multiple-choice',
    'matching',
    'type-write',
    'review',
] as const;

type Reader = Pick<Db, 'select'>;

const Timestamp = z.iso.datetime({ offset: true });

const SessionRow = z.strictObject({
    id: z.uuid(),
    userId: z.string().min(1),
    assignmentId: z.uuid(),
    studysetUUID: z.string(),
    mode: z.enum(STUDY_MODES),
    totalCards: z.number().int().min(0).max(100_000),
    startedAt: Timestamp,
    completedAt: Timestamp.nullable(),
});

const AttemptRow = z.strictObject({
    id: z.uuid(),
    sessionId: z.uuid(),
    userId: z.string().min(1),
    cardUUID: z.string().min(1).max(100),
    correct: z.boolean(),
    answeredAt: Timestamp,
    prompt: z.string().max(4 * ATTEMPT_PROMPT_MAX),
});

type SessionInput = z.infer<typeof SessionRow>;
type AttemptInput = z.infer<typeof AttemptRow>;

export type ScoredAttempt = {
    id: string;
    cardUUID: string;
    correct: boolean;
    answeredAt: Date;
};

export type StudentProgressView = {
    userId: string;
    name: string;
    email: string;
    status: 'not_started' | 'in_progress' | 'completed';
    // 0..100, over finished sessions only.
    bestAccuracy: number | null;
    timeSpentSeconds: number;
    late: boolean;
    // The first finished session.
    completedAt: string | null;
    lastActivityAt: string | null;
};

export type CardMissStats = {
    cardUUID: string;
    // Students with at least one miss.
    missedBy: number;
    misses: number;
    answers: number;
};

export type MissedCardView = CardMissStats & {
    prompt: string;
    // No longer in the set: prompt is the latest snapshot.
    deleted: boolean;
};

// Sum of the gaps between a session's events, each capped.
export function activeSeconds(
    startedAt: Date,
    answeredAt: Date[],
    completedAt: Date | null,
    gapCapMs = IDLE_GAP_CAP_MS
): number {
    const events = [startedAt, ...answeredAt];
    if (completedAt) events.push(completedAt);
    const times = events.map((d) => d.getTime()).sort((a, b) => a - b);
    let ms = 0;
    for (let i = 1; i < times.length; i++) {
        const gap = (times[i] ?? 0) - (times[i - 1] ?? 0);
        ms += Math.min(Math.max(gap, 0), gapCapMs);
    }
    return Math.round(ms / 1000);
}

// One per card: the earliest answer, a tie going to the smaller id.
export function firstAnswers(attempts: ScoredAttempt[]): ScoredAttempt[] {
    const first = new Map<string, ScoredAttempt>();
    for (const a of attempts) {
        const seen = first.get(a.cardUUID);
        const earlier =
            !seen ||
            a.answeredAt.getTime() < seen.answeredAt.getTime() ||
            (a.answeredAt.getTime() === seen.answeredAt.getTime() &&
                a.id < seen.id);
        if (earlier) first.set(a.cardUUID, a);
    }
    return [...first.values()];
}

// Each card's first answer counts; cards never answered count as missed.
export function sessionAccuracy(
    totalCards: number,
    attempts: ScoredAttempt[]
): number | null {
    if (attempts.length === 0) return null;
    const first = firstAnswers(attempts);
    const correct = first.filter((a) => a.correct).length;
    const denominator = Math.max(totalCards, first.length);
    return Math.min(100, (correct / denominator) * 100);
}

// Per session, each card's first answer counts. Ranked by how many students
// missed it, then total misses, then miss rate.
export function rankMissedCards(
    sessions: { userId: string; attempts: ScoredAttempt[] }[],
    limit = MISSED_CARDS_MAX
): CardMissStats[] {
    const byCard = new Map<
        string,
        { misses: number; answers: number; students: Set<string> }
    >();
    for (const { userId, attempts } of sessions) {
        for (const a of firstAnswers(attempts)) {
            const card = byCard.get(a.cardUUID) ?? {
                misses: 0,
                answers: 0,
                students: new Set<string>(),
            };
            card.answers++;
            if (!a.correct) {
                card.misses++;
                card.students.add(userId);
            }
            byCard.set(a.cardUUID, card);
        }
    }
    const ranked: CardMissStats[] = [];
    for (const [cardUUID, c] of byCard) {
        if (c.misses === 0) continue;
        ranked.push({
            cardUUID,
            missedBy: c.students.size,
            misses: c.misses,
            answers: c.answers,
        });
    }
    // Miss rates compared by cross-multiplying, without floats.
    ranked.sort(
        (a, b) =>
            b.missedBy - a.missedBy ||
            b.misses - a.misses ||
            b.misses * a.answers - a.misses * b.answers ||
            (a.cardUUID < b.cardUUID ? -1 : a.cardUUID > b.cardUUID ? 1 : 0)
    );
    return ranked.slice(0, limit);
}

// How far the batch's latest time is ahead of the server's clock. Shifting
// every time back by it keeps a fast device's order and gaps.
export function batchSkewMs(isoTimes: string[], now: Date): number {
    let latest = -Infinity;
    for (const t of isoTimes) latest = Math.max(latest, Date.parse(t));
    return Math.max(0, latest - now.getTime());
}

type Parsed<T> = { ok: T[]; rejected: AnswerRowResults['rejected'] };

// A row without a UUID id can't be reported back, so it's dropped.
function parseRows<T>(rows: unknown[], schema: z.ZodType<T>): Parsed<T> {
    const out: Parsed<T> = { ok: [], rejected: [] };
    for (const row of rows) {
        const id =
            typeof row === 'object' && row !== null
                ? (row as { id?: unknown }).id
                : undefined;
        if (!isStudysetUUID(id)) continue;
        const parsed = schema.safeParse(row);
        if (parsed.success) out.ok.push(parsed.data);
        else out.rejected.push({ id, reason: 'invalid' });
    }
    return out;
}

function cardTerms(cards: unknown): Map<string, string> {
    const terms = new Map<string, string>();
    if (!Array.isArray(cards)) return terms;
    for (const card of cards) {
        if (typeof card !== 'object' || card === null) continue;
        const { cardUUID, term } = card as Record<string, unknown>;
        if (typeof cardUUID === 'string') {
            terms.set(cardUUID, normalizeText(term));
        }
    }
    return terms;
}

export function recordAnswers(
    db: Db,
    userId: string,
    batch: { sessions: unknown[]; attempts: unknown[]; sentAt?: string },
    now = new Date()
): AnswerBatchResult {
    const sessions = parseRows<SessionInput>(batch.sessions, SessionRow);
    const attempts = parseRows<AttemptInput>(batch.attempts, AttemptRow);
    // sentAt is the device's clock at upload, so every batch from one
    // device moves back by the same amount.
    const skew = batchSkewMs(
        [
            ...(batch.sentAt ? [batch.sentAt] : []),
            ...sessions.ok.flatMap((s) =>
                s.completedAt ? [s.startedAt, s.completedAt] : [s.startedAt]
            ),
            ...attempts.ok.map((a) => a.answeredAt),
        ],
        now
    );
    const time = (value: string) => new Date(Date.parse(value) - skew);

    const result: AnswerBatchResult = {
        sessions: { accepted: [], rejected: sessions.rejected },
        attempts: { accepted: [], rejected: attempts.rejected },
    };
    const reject = (
        into: AnswerRowResults,
        id: string,
        reason: AnswerRejectReason
    ) => into.rejected.push({ id, reason });

    return db.transaction(
        (tx) => {
            const sessionCounts = new Map<string, number>();
            const attemptCounts = new Map<string, number>();
            const sessionCount = (assignmentId: string) => {
                let n = sessionCounts.get(assignmentId);
                if (n === undefined) {
                    n =
                        tx
                            .select({ n: sql<number>`count(*)` })
                            .from(studySession)
                            .where(
                                and(
                                    eq(studySession.assignmentId, assignmentId),
                                    eq(studySession.userId, userId)
                                )
                            )
                            .get()?.n ?? 0;
                    sessionCounts.set(assignmentId, n);
                }
                return n;
            };
            const attemptCount = (assignmentId: string) => {
                let n = attemptCounts.get(assignmentId);
                if (n === undefined) {
                    n =
                        tx
                            .select({ n: sql<number>`count(*)` })
                            .from(studyAttempt)
                            .innerJoin(
                                studySession,
                                eq(studySession.id, studyAttempt.sessionId)
                            )
                            .where(
                                and(
                                    eq(studySession.assignmentId, assignmentId),
                                    eq(studySession.userId, userId)
                                )
                            )
                            .get()?.n ?? 0;
                    attemptCounts.set(assignmentId, n);
                }
                return n;
            };

            // In start order, so when a batch holds more new sessions than
            // the attempts left, the earliest ones are the attempts (#280).
            const inStartOrder = [...sessions.ok].sort(
                (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)
            );
            for (const s of inStartOrder) {
                const into = result.sessions;
                if (s.userId !== userId) {
                    reject(into, s.id, 'wrong_user');
                    continue;
                }
                const assignment = tx
                    .select({
                        classId: classroomAssignment.classroomId,
                        studysetUUID: classroomAssignment.studysetUUID,
                        settings: classroomAssignment.settings,
                    })
                    .from(classroomAssignment)
                    .where(eq(classroomAssignment.id, s.assignmentId))
                    .get();
                if (!assignment) {
                    reject(into, s.id, 'no_assignment');
                    continue;
                }
                if (memberRole(tx, assignment.classId, userId) !== 'student') {
                    reject(into, s.id, 'not_student');
                    continue;
                }
                if (s.studysetUUID !== assignment.studysetUUID) {
                    reject(into, s.id, 'set_mismatch');
                    continue;
                }
                const existing = tx
                    .select({
                        userId: studySession.userId,
                        assignmentId: studySession.assignmentId,
                        completedAt: studySession.completedAt,
                    })
                    .from(studySession)
                    .where(eq(studySession.id, s.id))
                    .get();
                if (existing) {
                    if (existing.userId !== userId) {
                        reject(into, s.id, 'wrong_user');
                        continue;
                    }
                    if (existing.assignmentId !== s.assignmentId) {
                        reject(into, s.id, 'invalid');
                        continue;
                    }
                    if (existing.completedAt === null && s.completedAt) {
                        tx.update(studySession)
                            .set({ completedAt: time(s.completedAt) })
                            .where(eq(studySession.id, s.id))
                            .run();
                    }
                    into.accepted.push(s.id);
                    continue;
                }
                // Devices upload a session only once it has an answer, so each
                // one is an attempt, finished or not (#280). Known sessions were
                // let through above, so a resend or completion still lands.
                const { maxAttempts } = resolveAssignmentSettings(
                    DEFAULT_ASSIGNMENT_SETTINGS,
                    assignment.settings
                );
                if (
                    maxAttempts !== null &&
                    sessionCount(s.assignmentId) >= maxAttempts
                ) {
                    reject(into, s.id, 'max_attempts');
                    continue;
                }
                if (
                    sessionCount(s.assignmentId) >= SESSIONS_PER_ASSIGNMENT_MAX
                ) {
                    reject(into, s.id, 'too_many');
                    continue;
                }
                tx.insert(studySession)
                    .values({
                        id: s.id,
                        userId,
                        assignmentId: s.assignmentId,
                        studysetUUID: s.studysetUUID,
                        mode: s.mode,
                        totalCards: s.totalCards,
                        startedAt: time(s.startedAt),
                        completedAt: s.completedAt ? time(s.completedAt) : null,
                        receivedAt: now,
                    })
                    .run();
                sessionCounts.set(
                    s.assignmentId,
                    sessionCount(s.assignmentId) + 1
                );
                into.accepted.push(s.id);
            }

            const studentIn = new Map<string, boolean>();
            const isStudent = (classId: string) => {
                let ok = studentIn.get(classId);
                if (ok === undefined) {
                    ok = memberRole(tx, classId, userId) === 'student';
                    studentIn.set(classId, ok);
                }
                return ok;
            };

            const termsBySet = new Map<string, Map<string, string>>();
            const termsOf = (studysetUUID: string) => {
                let terms = termsBySet.get(studysetUUID);
                if (!terms) {
                    const row = tx
                        .select({ cards: studyset.cards })
                        .from(studyset)
                        .where(eq(studyset.studysetUUID, studysetUUID))
                        .get();
                    terms = cardTerms(row?.cards);
                    termsBySet.set(studysetUUID, terms);
                }
                return terms;
            };

            for (const a of attempts.ok) {
                const into = result.attempts;
                if (a.userId !== userId) {
                    reject(into, a.id, 'wrong_user');
                    continue;
                }
                const existing = tx
                    .select({
                        userId: studyAttempt.userId,
                        sessionId: studyAttempt.sessionId,
                    })
                    .from(studyAttempt)
                    .where(eq(studyAttempt.id, a.id))
                    .get();
                if (existing) {
                    if (
                        existing.userId === userId &&
                        existing.sessionId === a.sessionId
                    ) {
                        into.accepted.push(a.id);
                    } else {
                        reject(into, a.id, 'wrong_user');
                    }
                    continue;
                }
                const owner = tx
                    .select({
                        userId: studySession.userId,
                        assignmentId: studySession.assignmentId,
                        studysetUUID: studySession.studysetUUID,
                        classId: classroomAssignment.classroomId,
                        sharedSet: classroomStudyset.studysetUUID,
                    })
                    .from(studySession)
                    .leftJoin(
                        classroomAssignment,
                        eq(classroomAssignment.id, studySession.assignmentId)
                    )
                    .leftJoin(
                        classroomStudyset,
                        and(
                            eq(
                                classroomStudyset.classroomId,
                                classroomAssignment.classroomId
                            ),
                            eq(
                                classroomStudyset.studysetUUID,
                                classroomAssignment.studysetUUID
                            )
                        )
                    )
                    .where(eq(studySession.id, a.sessionId))
                    .get();
                if (!owner) {
                    reject(into, a.id, 'unknown_session');
                    continue;
                }
                if (owner.userId !== userId) {
                    reject(into, a.id, 'wrong_user');
                    continue;
                }
                const { assignmentId, classId } = owner;
                if (assignmentId === null || classId === null) {
                    reject(into, a.id, 'no_assignment');
                    continue;
                }
                // Still a student of the class, as when the session began.
                if (!isStudent(classId)) {
                    reject(into, a.id, 'not_student');
                    continue;
                }
                if (attemptCount(assignmentId) >= ATTEMPTS_PER_ASSIGNMENT_MAX) {
                    reject(into, a.id, 'too_many');
                    continue;
                }
                // Once the class loses the set, its later edits aren't the
                // class's to see: keep the term the student studied.
                const term =
                    owner.sharedSet === null
                        ? undefined
                        : termsOf(owner.studysetUUID).get(a.cardUUID);
                const prompt = truncateText(
                    term || normalizeText(a.prompt),
                    ATTEMPT_PROMPT_MAX
                );
                tx.insert(studyAttempt)
                    .values({
                        id: a.id,
                        sessionId: a.sessionId,
                        userId,
                        cardUUID: a.cardUUID,
                        prompt,
                        correct: a.correct,
                        answeredAt: time(a.answeredAt),
                        receivedAt: now,
                    })
                    .onConflictDoNothing()
                    .run();
                attemptCounts.set(assignmentId, attemptCount(assignmentId) + 1);
                into.accepted.push(a.id);
            }
            return result;
        },
        { behavior: 'immediate' }
    );
}

type SessionRecord = Pick<
    InferSelectModel<typeof studySession>,
    'id' | 'userId' | 'totalCards' | 'startedAt' | 'completedAt'
>;

export function assignmentProgress(
    db: Reader,
    classId: string,
    viewerId: string,
    assignmentId: string,
    now = new Date()
):
    | {
          assignment: ClassAssignmentView;
          students: StudentProgressView[];
          missedCards: MissedCardView[];
      }
    | 'not_member'
    | 'forbidden'
    | 'no_target' {
    const role = memberRole(db, classId, viewerId);
    if (role === null) return 'not_member';
    if (!canManage(role)) return 'forbidden';
    const assignment = getAssignmentView(db, classId, assignmentId, viewerId);
    if (!assignment) return 'no_target';

    const students = db
        .select({ userId: user.id, name: user.name, email: user.email })
        .from(classroomMember)
        .innerJoin(user, eq(user.id, classroomMember.userId))
        .where(
            and(
                eq(classroomMember.classroomId, classId),
                eq(classroomMember.role, 'student')
            )
        )
        .orderBy(sql`${user.name} collate nocase`, asc(user.id))
        .all();
    const studentIds = students.map((s) => s.userId);

    const sessions: SessionRecord[] =
        studentIds.length === 0
            ? []
            : db
                  .select({
                      id: studySession.id,
                      userId: studySession.userId,
                      totalCards: studySession.totalCards,
                      startedAt: studySession.startedAt,
                      completedAt: studySession.completedAt,
                  })
                  .from(studySession)
                  .where(
                      and(
                          eq(studySession.assignmentId, assignmentId),
                          inArray(studySession.userId, studentIds)
                      )
                  )
                  .all();
    const attempts =
        sessions.length === 0
            ? []
            : db
                  .select({
                      id: studyAttempt.id,
                      sessionId: studyAttempt.sessionId,
                      cardUUID: studyAttempt.cardUUID,
                      correct: studyAttempt.correct,
                      answeredAt: studyAttempt.answeredAt,
                  })
                  .from(studyAttempt)
                  .innerJoin(
                      studySession,
                      eq(studySession.id, studyAttempt.sessionId)
                  )
                  .where(
                      and(
                          eq(studySession.assignmentId, assignmentId),
                          inArray(studySession.userId, studentIds)
                      )
                  )
                  .orderBy(
                      asc(studyAttempt.sessionId),
                      asc(studyAttempt.answeredAt),
                      asc(studyAttempt.id)
                  )
                  .all();

    const attemptsBySession = new Map<string, ScoredAttempt[]>();
    for (const a of attempts) {
        const list = attemptsBySession.get(a.sessionId) ?? [];
        list.push(a);
        attemptsBySession.set(a.sessionId, list);
    }
    const sessionsByUser = new Map<string, SessionRecord[]>();
    for (const s of sessions) {
        const list = sessionsByUser.get(s.userId) ?? [];
        list.push(s);
        sessionsByUser.set(s.userId, list);
    }
    const dueAt = assignment.dueAt ? new Date(assignment.dueAt) : null;

    const ranked = rankMissedCards(
        sessions.map((s) => ({
            userId: s.userId,
            attempts: attemptsBySession.get(s.id) ?? [],
        }))
    );
    const terms =
        ranked.length === 0
            ? new Map<string, string>()
            : cardTerms(
                  db
                      .select({ cards: studyset.cards })
                      .from(studyset)
                      .where(eq(studyset.studysetUUID, assignment.studysetUUID))
                      .get()?.cards
              );
    // Edits made after the class lost the set aren't the class's to see.
    const shared =
        db
            .select({ id: classroomStudyset.studysetUUID })
            .from(classroomStudyset)
            .where(
                and(
                    eq(classroomStudyset.classroomId, classId),
                    eq(classroomStudyset.studysetUUID, assignment.studysetUUID)
                )
            )
            .get() !== undefined;
    const missedCards = ranked.map((stats): MissedCardView => {
        const term = terms.get(stats.cardUUID);
        // Not truthiness: an image-only card in the set has an empty term.
        if (shared && term !== undefined) {
            return {
                ...stats,
                prompt: truncateText(term, ATTEMPT_PROMPT_MAX),
                deleted: false,
            };
        }
        const latest = db
            .select({ prompt: studyAttempt.prompt })
            .from(studyAttempt)
            .innerJoin(
                studySession,
                eq(studySession.id, studyAttempt.sessionId)
            )
            .where(
                and(
                    eq(studySession.assignmentId, assignmentId),
                    inArray(studySession.userId, studentIds),
                    eq(studyAttempt.cardUUID, stats.cardUUID)
                )
            )
            .orderBy(desc(studyAttempt.answeredAt), desc(studyAttempt.id))
            .limit(1)
            .get();
        return {
            ...stats,
            prompt: latest?.prompt ?? '',
            deleted: shared && term === undefined,
        };
    });

    return {
        assignment,
        missedCards,
        students: students.map(({ userId, name, email }) =>
            studentProgress(
                userId,
                name,
                // A teacher-created account has no email to show or export.
                isPlaceholderEmail(email) ? '' : email,
                sessionsByUser.get(userId) ?? [],
                attemptsBySession,
                dueAt,
                now
            )
        ),
    };
}

function studentProgress(
    userId: string,
    name: string,
    email: string,
    sessions: SessionRecord[],
    attemptsBySession: Map<string, ScoredAttempt[]>,
    dueAt: Date | null,
    now: Date
): StudentProgressView {
    let bestAccuracy: number | null = null;
    let completedAt: Date | null = null;
    let lastActivity: number | null = null;
    let timeSpentSeconds = 0;
    for (const s of sessions) {
        const attempts = attemptsBySession.get(s.id) ?? [];
        const answeredAt = attempts.map((a) => a.answeredAt);
        timeSpentSeconds += activeSeconds(
            s.startedAt,
            answeredAt,
            s.completedAt
        );
        for (const t of [s.startedAt, s.completedAt, ...answeredAt]) {
            if (t) lastActivity = Math.max(lastActivity ?? 0, t.getTime());
        }
        // A finished session reached the end with at least one answer.
        if (s.completedAt === null || attempts.length === 0) continue;
        if (!completedAt || s.completedAt < completedAt) {
            completedAt = s.completedAt;
        }
        const accuracy = sessionAccuracy(s.totalCards, attempts);
        if (accuracy !== null) {
            bestAccuracy = Math.max(bestAccuracy ?? 0, accuracy);
        }
    }
    const status =
        completedAt !== null
            ? 'completed'
            : sessions.length > 0
              ? 'in_progress'
              : 'not_started';
    return {
        userId,
        name,
        email,
        status,
        bestAccuracy,
        timeSpentSeconds,
        late: dueAt !== null && (completedAt ?? now) > dueAt,
        completedAt: completedAt?.toISOString() ?? null,
        lastActivityAt:
            lastActivity === null ? null : new Date(lastActivity).toISOString(),
    };
}
