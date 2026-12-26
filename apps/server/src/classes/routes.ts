import {
    ANSWER_BATCH_ATTEMPTS_MAX,
    ANSWER_BATCH_SESSIONS_MAX,
    ASSIGNMENT_TITLE_MAX,
    type AssignmentStudySettings,
    CLASS_BULK_STUDENTS_MAX,
    CLASS_INVITE_USES_MAX,
    CLASS_NAME_MAX,
    isValidAssignmentSettingsInput,
    JOIN_EXPIRY_DAYS_MAX,
    normalizeJoinCode,
} from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import { ipRateKey, pickClientIp, socketIp } from '../auth/client-ip';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import { requireFeature } from '../http/feature-gate';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { FixedWindowLimiter } from '../http/rate-limit';
import {
    noStore,
    requireSession,
    requireTeacher,
    sessionUnlessRead,
    type SessionEnv,
} from '../http/session';
import { getAssignmentDefaults } from '../settings';
import { readAccess } from '../studysets/access';
import { toClassView } from '../studysets/class-view';
import {
    isStudysetUUID,
    MAX_BATCH_STUDYSETS,
    parseStudysetUUIDList,
} from '../studysets/updates';
import {
    createAssignment,
    deleteAssignment,
    getAssignmentForMember,
    listClassAssignments,
    listDueAssignments,
} from './assignments';
import {
    createClassInvite,
    findInviteTarget,
    hasInviteRole,
    joinByInvite,
    listClassInvites,
    revokeClassInvite,
} from './class-invites';
import {
    addSetsToClass,
    listClassSets,
    removeSetFromClass,
} from './class-sets';
import {
    canManage,
    createClass,
    deleteClass,
    findClassByCode,
    getClassFor,
    joinClass,
    type JoinTarget,
    listClassesFor,
    listMembers,
    memberRole,
    renameClass,
} from './classes';
import {
    type ControlResult,
    regenerateJoinCode,
    setJoinSettings,
} from './joining';
import { assignmentProgress, recordAnswers } from './progress';
import { createStudentAccounts } from './provisioning';
import { leaderboardStatus } from './leaderboard';
import { leaderboardRoutes } from './leaderboard-routes';
import type { StreamHub } from './stream-hub';
import { streamRoutes } from './stream-routes';
import {
    leaveClass,
    removeMember,
    setMemberRole,
    transferOwnership,
} from './members';

const BODY_LIMIT_BYTES = 16 * 1024;
// A full answer batch: 200 attempts with prompts, plus 50 session headers.
const SYNC_BODY_LIMIT_BYTES = 512 * 1024;
const WINDOW_MS = 15 * 60_000;
// IP keys are attacker-chosen. Per-key limits hold only while the distinct
// missing keys in one window fit in the map; this covers a whole IPv6 /48.
const IP_MAX_KEYS = 100_000;
const UNKNOWN_IP = 'unknown';

// Only failed lookups count. Signed-in typos behind one school NAT share the
// larger IP budget, and an anonymous flood can't touch it.
export const JOIN_LIMITS = {
    user: { windowMs: WINDOW_MS, max: 10 },
    signedInIp: { windowMs: WINDOW_MS, max: 300, maxKeys: IP_MAX_KEYS },
    anonymousIp: { windowMs: WINDOW_MS, max: 50, maxKeys: IP_MAX_KEYS },
} as const;

// Each upload hashes up to CLASS_BULK_STUDENTS_MAX passwords.
export const BULK_STUDENT_LIMITS = { windowMs: 60 * 60_000, max: 20 };
const BULK_STUDENTS_BODY_LIMIT_BYTES = 64 * 1024;

export type JoinLimits = {
    [K in keyof typeof JOIN_LIMITS]: {
        windowMs: number;
        max: number;
        maxKeys?: number;
    };
};

const ClassNameSchema = z.strictObject({ name: z.string() });
const SetRoleSchema = z.strictObject({
    role: z.enum(['co_teacher', 'student']),
});
const TransferSchema = z.strictObject({ userId: z.string().min(1) });
const BulkStudentsSchema = z.strictObject({
    students: z
        .array(
            z.strictObject({
                name: z.string(),
                username: z.string().nullable().optional(),
            })
        )
        .min(1)
        .max(CLASS_BULK_STUDENTS_MAX),
});
const Days = z.number().int().min(1).max(JOIN_EXPIRY_DAYS_MAX);
const JoinSettingsSchema = z
    .strictObject({
        enabled: z.boolean().optional(),
        expiresInDays: Days.nullable().optional(),
    })
    .refine((b) => b.enabled !== undefined || b.expiresInDays !== undefined);
const RegenerateCodeSchema = z.strictObject({
    revokeStudentInvites: z.boolean().optional(),
});
const CreateInviteSchema = z.strictObject({
    role: z.enum(['student', 'co_teacher']),
    expiresInDays: Days.nullable(),
    maxUses: z.number().int().min(1).max(CLASS_INVITE_USES_MAX).nullable(),
});
const CreateAssignmentSchema = z.strictObject({
    studysetUUID: z.string(),
    title: z.string(),
    dueAt: z.iso.datetime().nullable(),
    // Checked strictly by isValidAssignmentSettingsInput.
    settings: z.unknown().optional(),
});
// Rows are checked one by one in recordAnswers, so one bad row is reported
// back instead of failing the batch.
const AnswerBatchSchema = z.strictObject({
    sessions: z.array(z.unknown()).max(ANSWER_BATCH_SESSIONS_MAX),
    attempts: z.array(z.unknown()).max(ANSWER_BATCH_ATTEMPTS_MAX),
    sentAt: z.iso.datetime({ offset: true }).optional(),
});

// Shared by the member routes: how each refusal reads over HTTP.
const MEMBER_ERRORS = {
    not_member: [404, 'Not found'],
    no_target: [404, 'Not found'],
    forbidden: [403, 'Forbidden'],
    self: [400, 'Use leave to remove yourself'],
    owner: [409, 'Transfer ownership before leaving'],
    not_co_teacher: [409, 'Only a co-teacher can become the owner'],
    not_teacher: [409, 'Only approved teachers can be co-teachers'],
    too_many: [409, 'Too many active invites'],
    archived: [409, 'Class is archived'],
    not_shared: [404, 'Study set not found'],
    too_many_assignments: [409, 'Too many assignments'],
} as const;

type Lookup =
    | { kind: 'found'; target: JoinTarget }
    | { kind: 'response'; response: Response };

export function classRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    enabled: boolean;
    // Publishing to Explore (QZ_PUBLISH): whether a set may read as public.
    publish: boolean;
    trustProxy: boolean;
    joinLimits?: JoinLimits;
    bulkStudentLimits?: { windowMs: number; max: number };
    // The class stream (#281), off unless both flags are on.
    streamEnabled?: boolean;
    streamHub: StreamHub;
    /** Tests only: the stream heartbeat interval. */
    streamHeartbeatMs?: number;
    // Class leaderboards, off unless both flags are on.
    leaderboardsEnabled?: boolean;
}): Hono<SessionEnv> {
    const { db, auth, trustProxy } = deps;
    const limits = deps.joinLimits ?? JOIN_LIMITS;
    const perUser = new FixedWindowLimiter(limits.user);
    const signedInIp = new FixedWindowLimiter(limits.signedInIp);
    const anonymousIp = new FixedWindowLimiter(limits.anonymousIp);
    const bulkStudents = new FixedWindowLimiter(
        deps.bulkStudentLimits ?? BULK_STUDENT_LIMITS
    );
    let warnedUntrustedProxy = false;
    const routes = new Hono<SessionEnv>();

    // The limiters that apply to this caller, with their keys.
    const joinBuckets = (c: Context<SessionEnv>) => {
        const forwardedFor = c.req.header('x-forwarded-for');
        if (!trustProxy && forwardedFor && !warnedUntrustedProxy) {
            warnedUntrustedProxy = true;
            console.warn(
                'A class join request carried X-Forwarded-For, but QZ_TRUST_PROXY is off, so all clients behind that proxy share one class-join rate limit. Set QZ_TRUST_PROXY=true if a reverse proxy fronts Quizaroni.'
            );
        }
        const ip = pickClientIp(socketIp(c), forwardedFor, trustProxy);
        const ipKey = ip === undefined ? undefined : ipRateKey(ip);
        // sessionUnlessRead leaves userId unset for an anonymous preview.
        const userId = c.get('userId') as string | undefined;
        const buckets: [FixedWindowLimiter, string][] = [];
        if (userId !== undefined) {
            // Without an address, the per-account limit still applies.
            buckets.push([perUser, userId]);
            if (ipKey !== undefined) buckets.push([signedInIp, ipKey]);
        } else {
            // An anonymous caller with no readable address shares one bucket
            // rather than getting none.
            buckets.push([anonymousIp, ipKey ?? UNKNOWN_IP]);
        }
        return buckets;
    };

    // A blocked caller gets 429 even for a correct code, or 429 vs 200
    // would tell a guesser which codes exist. Hits are never counted.
    const lookUp = (c: Context<SessionEnv>): Lookup => {
        const buckets = joinBuckets(c);
        const waits = buckets
            .map(([limiter, key]) => limiter.peek(key))
            .flatMap((r) => (r.ok ? [] : [r.retryAfterSeconds]));
        if (waits.length > 0) {
            c.header('Retry-After', String(Math.max(...waits)));
            return {
                kind: 'response',
                response: c.json(
                    { message: 'Too many attempts. Try again later.' },
                    429
                ),
            };
        }
        const code = normalizeJoinCode(c.req.param('code') ?? '');
        const target = code === null ? null : findClassByCode(db, code);
        if (target === null) {
            for (const [limiter, key] of buckets) limiter.take(key);
            return {
                kind: 'response',
                response: c.json({ message: 'Not found' }, 404),
            };
        }
        return { kind: 'found', target };
    };

    routes.use('*', noStore());
    routes.use('*', requireFeature(deps.enabled));
    routes.use('/join/*', sessionUnlessRead(auth));

    // Session optional: the join page shows the class before sign-up.
    routes.get('/join/:code', (c) => {
        const found = lookUp(c);
        if (found.kind === 'response') return found.response;
        const { target } = found;
        const userId = c.get('userId') as string | undefined;
        const isMember =
            userId !== undefined && memberRole(db, target.id, userId) !== null;
        return c.json({
            class: { name: target.name, teacherName: target.teacherName },
            classId: isMember ? target.id : null,
        });
    });

    routes.post('/join/:code', (c) => {
        const found = lookUp(c);
        if (found.kind === 'response') return found.response;
        const { target } = found;
        const result = joinClass(db, target.id, c.get('userId'));
        return c.json({
            classId: target.id,
            name: target.name,
            alreadyMember: result === 'already_member',
        });
    });

    // Not rate-limited: a 256-bit token can't be guessed, and a malformed
    // one never reaches the database. classId is set only when joining would
    // change nothing, so a student opening a co-teacher invite can accept it.
    routes.get('/join/invite/:token', (c) => {
        const target = findInviteTarget(db, c.req.param('token'));
        if (target === null) return c.json({ message: 'Not found' }, 404);
        const userId = c.get('userId') as string | undefined;
        const has =
            userId !== undefined &&
            hasInviteRole(memberRole(db, target.id, userId), target.role);
        return c.json({
            class: { name: target.name, teacherName: target.teacherName },
            classId: has ? target.id : null,
            role: target.role,
        });
    });

    routes.post('/join/invite/:token', (c) => {
        const result = joinByInvite(db, c.req.param('token'), c.get('userId'));
        if (result === 'not_found') {
            return c.json({ message: 'Not found' }, 404);
        }
        if (result === 'not_teacher') {
            const [status, message] = MEMBER_ERRORS.not_teacher;
            return c.json({ message }, status);
        }
        return c.json(result);
    });

    routes.get('/', requireSession(auth), (c) =>
        c.json({ classes: listClassesFor(db, c.get('userId')) })
    );

    routes.post(
        '/',
        requireTeacher(auth, db),
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const body = await readJsonBody(c);
            if (body === INVALID_JSON) {
                return c.json({ message: 'Invalid JSON' }, 400);
            }
            const parsed = ClassNameSchema.safeParse(body);
            const name = parsed.success ? parsed.data.name.trim() : '';
            if (name.length < 1 || name.length > CLASS_NAME_MAX) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return c.json(
                { class: createClass(db, c.get('userId'), name) },
                201
            );
        }
    );

    // Only sets the caller owns or reads through a class. A set that is only
    // public stays on /api/public, so the client never treats it as a class
    // set.
    routes.get('/studysets/:studysetUUID', requireSession(auth), (c) => {
        const id = c.req.param('studysetUUID');
        const access = isStudysetUUID(id)
            ? readAccess(db, c.get('userId'), id, {
                  classes: true,
                  publish: deps.publish,
              })
            : null;
        if (access !== 'owner' && access !== 'class') {
            return c.json({ message: 'Not found' }, 404);
        }
        const row = db
            .select()
            .from(studyset)
            .where(eq(studyset.studysetUUID, id))
            .get();
        if (!row) return c.json({ message: 'Not found' }, 404);
        return c.json({
            studyset: toClassView(row, { publish: deps.publish }),
        });
    });

    // Assignments in the caller's classes where they are a student.
    routes.get('/assignments/due', requireSession(auth), (c) =>
        c.json({ assignments: listDueAssignments(db, c.get('userId')) })
    );

    // What a new assignment's settings start from, so the dialog shows them.
    // Before /assignments/:assignmentId, which would match it.
    routes.get('/assignments/defaults', requireSession(auth), (c) =>
        c.json({ defaults: getAssignmentDefaults(db) })
    );

    // One assignment for a member of its class: the study view reads its
    // settings and the viewer's attempts from here.
    routes.get('/assignments/:assignmentId', requireSession(auth), (c) => {
        const id = c.req.param('assignmentId');
        const result = isStudysetUUID(id)
            ? getAssignmentForMember(db, id, c.get('userId'))
            : null;
        if (!result) return c.json({ message: 'Not found' }, 404);
        return c.json(result);
    });

    // Answers from assignment sessions, queued on the device. Idempotent.
    routes.post(
        '/assignments/sync',
        requireSession(auth),
        bodyLimit({
            maxSize: SYNC_BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const body = await readJsonBody(c);
            const parsed =
                body === INVALID_JSON
                    ? null
                    : AnswerBatchSchema.safeParse(body);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return c.json(recordAnswers(db, c.get('userId'), parsed.data));
        }
    );

    // Non-members get 404, which doesn't confirm the class exists.
    routes.get('/:classId', requireSession(auth), (c) => {
        const detail = getClassFor(db, c.req.param('classId'), c.get('userId'));
        if (!detail) return c.json({ message: 'Not found' }, 404);
        const leaderboard = deps.leaderboardsEnabled
            ? leaderboardStatus(db, detail.id, c.get('userId'))
            : null;
        return c.json({
            class: leaderboard ? { ...detail, leaderboard } : detail,
        });
    });

    // Emails only for the caller's role in this class (listMembers gates them).
    routes.get('/:classId/members', requireSession(auth), (c) => {
        const classId = c.req.param('classId');
        const role = memberRole(db, classId, c.get('userId'));
        if (role === null) return c.json({ message: 'Not found' }, 404);
        return c.json({ members: listMembers(db, classId, role) });
    });

    routes.get('/:classId/sets', requireSession(auth), (c) => {
        const classId = c.req.param('classId');
        const userId = c.get('userId');
        if (memberRole(db, classId, userId) === null) {
            return c.json({ message: 'Not found' }, 404);
        }
        return c.json({ sets: listClassSets(db, classId, userId) });
    });

    // A manager shares sets they own; students can't change the list.
    routes.post(
        '/:classId/sets',
        requireSession(auth),
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const classId = c.req.param('classId');
            const userId = c.get('userId');
            const role = memberRole(db, classId, userId);
            if (role === null) return c.json({ message: 'Not found' }, 404);
            if (!canManage(role)) return c.json({ message: 'Forbidden' }, 403);
            const body = await readJsonBody(c);
            if (body === INVALID_JSON) {
                return c.json({ message: 'Invalid JSON' }, 400);
            }
            const ids = parseStudysetUUIDList(
                body.studysetUUIDs,
                MAX_BATCH_STUDYSETS
            );
            if (!ids.ok) return c.json({ message: ids.message }, ids.status);
            if (ids.value.length === 0) {
                return c.json({ message: 'Invalid studysetUUIDs' }, 400);
            }
            const result = addSetsToClass(db, classId, userId, ids.value);
            if (result === 'not_found') {
                return c.json({ message: 'Study set not found' }, 404);
            }
            if (result === 'forbidden') {
                return c.json({ message: 'Forbidden' }, 403);
            }
            if (result === 'archived') {
                return c.json({ message: 'Class is archived' }, 409);
            }
            return c.json({ sets: listClassSets(db, classId, userId) });
        }
    );

    // Removing only narrows access, so it stays allowed on an archived class.
    // The owner unshares any set; a co-teacher only sets they own.
    routes.delete(
        '/:classId/sets/:studysetUUID',
        requireSession(auth),
        (c) => {
            const classId = c.req.param('classId');
            const userId = c.get('userId');
            const role = memberRole(db, classId, userId);
            if (role === null) return c.json({ message: 'Not found' }, 404);
            if (!canManage(role)) return c.json({ message: 'Forbidden' }, 403);
            if (role === 'co_teacher') {
                const owner = db
                    .select({ ownerId: studyset.ownerId })
                    .from(studyset)
                    .where(
                        eq(studyset.studysetUUID, c.req.param('studysetUUID'))
                    )
                    .get();
                if (owner?.ownerId !== userId) {
                    return c.json({ message: 'Forbidden' }, 403);
                }
            }
            const removed = removeSetFromClass(
                db,
                classId,
                c.req.param('studysetUUID')
            );
            return c.json({ removed });
        }
    );

    const memberResult = (
        c: Context<SessionEnv>,
        result: keyof typeof MEMBER_ERRORS | 'ok' | 'removed' | 'left'
    ) => {
        if (result === 'ok' || result === 'removed' || result === 'left') {
            return c.json({ ok: true });
        }
        const [status, message] = MEMBER_ERRORS[result];
        return c.json({ message }, status);
    };

    const readBody = async <T>(
        c: Context<SessionEnv>,
        schema: z.ZodType<T>
    ): Promise<T | null> => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return null;
        const parsed = schema.safeParse(body);
        return parsed.success ? parsed.data : null;
    };

    const memberBodyLimit = bodyLimit({
        maxSize: BODY_LIMIT_BYTES,
        onError: (c) => c.json({ message: 'Payload too large' }, 413),
    });

    // Creates student accounts from a roster (#275). The 201 carries the
    // temporary passwords, which exist nowhere else.
    routes.post(
        '/:classId/students',
        requireSession(auth),
        bodyLimit({
            maxSize: BULK_STUDENTS_BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const userId = c.get('userId');
            const slot = bulkStudents.take(userId);
            if (!slot.ok) {
                c.header('Retry-After', String(slot.retryAfterSeconds));
                return c.json(
                    { message: 'Too many uploads. Try again later.' },
                    429
                );
            }
            const body = await readBody(c, BulkStudentsSchema);
            if (body === null) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const result = await createStudentAccounts(
                db,
                c.req.param('classId'),
                userId,
                body.students
            );
            if (result === 'conflict') {
                return c.json({ message: 'Please try again' }, 409);
            }
            if (typeof result === 'string') return memberResult(c, result);
            if (result.status === 'invalid') {
                return c.json(
                    { message: 'Some rows need changes', errors: result.errors },
                    409
                );
            }
            return c.json({ students: result.students }, 201);
        }
    );

    routes.delete('/:classId/members/:userId', requireSession(auth), (c) =>
        memberResult(
            c,
            removeMember(
                db,
                c.req.param('classId'),
                c.get('userId'),
                c.req.param('userId')
            )
        )
    );

    routes.post(
        '/:classId/members/:userId/role',
        requireSession(auth),
        memberBodyLimit,
        async (c) => {
            const body = await readBody(c, SetRoleSchema);
            if (body === null) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return memberResult(
                c,
                setMemberRole(
                    db,
                    c.req.param('classId'),
                    c.get('userId'),
                    c.req.param('userId'),
                    body.role
                )
            );
        }
    );

    routes.post(
        '/:classId/transfer',
        requireSession(auth),
        memberBodyLimit,
        async (c) => {
            const body = await readBody(c, TransferSchema);
            if (body === null) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return memberResult(
                c,
                transferOwnership(
                    db,
                    c.req.param('classId'),
                    c.get('userId'),
                    body.userId
                )
            );
        }
    );

    // Answers with the class, so the page shows the new code and settings.
    const classResult = (
        c: Context<SessionEnv>,
        result: ControlResult
    ) => {
        if (result !== 'ok') return memberResult(c, result);
        const detail = getClassFor(
            db,
            c.req.param('classId')!,
            c.get('userId')
        );
        if (!detail) return c.json({ message: 'Not found' }, 404);
        return c.json({ class: detail });
    };

    routes.post(
        '/:classId/join-code',
        requireSession(auth),
        memberBodyLimit,
        async (c) => {
            const body = await readBody(c, RegenerateCodeSchema);
            if (body === null) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return classResult(
                c,
                regenerateJoinCode(
                    db,
                    c.req.param('classId'),
                    c.get('userId'),
                    undefined,
                    { revokeStudentInvites: body.revokeStudentInvites === true }
                )
            );
        }
    );

    routes.post(
        '/:classId/name',
        requireSession(auth),
        memberBodyLimit,
        async (c) => {
            const body = await readBody(c, ClassNameSchema);
            const name = body?.name.trim() ?? '';
            if (name.length < 1 || name.length > CLASS_NAME_MAX) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return classResult(
                c,
                renameClass(db, c.req.param('classId'), c.get('userId'), name)
            );
        }
    );

    routes.delete('/:classId', requireSession(auth), (c) => {
        const result = deleteClass(
            db,
            c.req.param('classId'),
            c.get('userId')
        );
        return memberResult(c, result === 'deleted' ? 'ok' : result);
    });

    routes.post(
        '/:classId/join-settings',
        requireSession(auth),
        memberBodyLimit,
        async (c) => {
            const body = await readBody(c, JoinSettingsSchema);
            if (body === null) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return classResult(
                c,
                setJoinSettings(
                    db,
                    c.req.param('classId'),
                    c.get('userId'),
                    body
                )
            );
        }
    );

    routes.get('/:classId/invites', requireSession(auth), (c) => {
        const classId = c.req.param('classId');
        const role = memberRole(db, classId, c.get('userId'));
        if (role === null) return c.json({ message: 'Not found' }, 404);
        if (!canManage(role)) return c.json({ message: 'Forbidden' }, 403);
        return c.json({ invites: listClassInvites(db, classId) });
    });

    routes.post(
        '/:classId/invites',
        requireSession(auth),
        memberBodyLimit,
        async (c) => {
            const body = await readBody(c, CreateInviteSchema);
            if (body === null) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const result = createClassInvite(
                db,
                c.req.param('classId'),
                c.get('userId'),
                body
            );
            if (typeof result === 'string') return memberResult(c, result);
            return c.json(result, 201);
        }
    );

    routes.delete('/:classId/invites/:inviteId', requireSession(auth), (c) =>
        memberResult(
            c,
            revokeClassInvite(
                db,
                c.req.param('classId'),
                c.get('userId'),
                c.req.param('inviteId')
            )
        )
    );

    routes.get('/:classId/assignments', requireSession(auth), (c) => {
        const classId = c.req.param('classId');
        const userId = c.get('userId');
        if (memberRole(db, classId, userId) === null) {
            return c.json({ message: 'Not found' }, 404);
        }
        return c.json({
            assignments: listClassAssignments(db, classId, userId),
        });
    });

    routes.post(
        '/:classId/assignments',
        requireSession(auth),
        memberBodyLimit,
        async (c) => {
            const body = await readBody(c, CreateAssignmentSchema);
            const title = body?.title.trim() ?? '';
            if (
                body === null ||
                !isStudysetUUID(body.studysetUUID) ||
                title.length === 0 ||
                title.length > ASSIGNMENT_TITLE_MAX ||
                (body.settings !== undefined &&
                    !isValidAssignmentSettingsInput(body.settings))
            ) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const result = createAssignment(
                db,
                c.req.param('classId'),
                c.get('userId'),
                {
                    studysetUUID: body.studysetUUID,
                    title,
                    dueAt: body.dueAt ? new Date(body.dueAt) : null,
                    settings: body.settings as
                        | Partial<AssignmentStudySettings>
                        | undefined,
                }
            );
            if (typeof result === 'string') {
                return memberResult(
                    c,
                    result === 'too_many' ? 'too_many_assignments' : result
                );
            }
            return c.json({ assignment: result }, 201);
        }
    );

    routes.delete(
        '/:classId/assignments/:assignmentId',
        requireSession(auth),
        (c) => {
            const result = deleteAssignment(
                db,
                c.req.param('classId'),
                c.get('userId'),
                c.req.param('assignmentId')
            );
            return memberResult(c, result === 'deleted' ? 'ok' : result);
        }
    );

    routes.get(
        '/:classId/assignments/:assignmentId/progress',
        requireSession(auth),
        (c) => {
            const result = assignmentProgress(
                db,
                c.req.param('classId'),
                c.get('userId'),
                c.req.param('assignmentId')
            );
            if (typeof result === 'string') return memberResult(c, result);
            return c.json(result);
        }
    );

    // Takes no input; membership is the session's user.
    routes.post('/:classId/leave', requireSession(auth), (c) =>
        memberResult(c, leaveClass(db, c.req.param('classId'), c.get('userId')))
    );

    routes.route(
        '/',
        streamRoutes({
            db,
            auth,
            enabled: deps.streamEnabled ?? false,
            hub: deps.streamHub,
            heartbeatMs: deps.streamHeartbeatMs,
        })
    );

    routes.route(
        '/',
        leaderboardRoutes({
            db,
            auth,
            enabled: deps.leaderboardsEnabled ?? false,
        })
    );

    return routes;
}
