import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createClassInvite } from '../classes/class-invites';
import { createClass, joinClass } from '../classes/classes';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    account,
    classroom,
    classroomAssignment,
    classroomInvite,
    classroomMember,
    classroomStudyset,
    mailOutbox,
    registrationInvite,
    resetEmailLog,
    session,
    studyAttempt,
    studyset,
    studySession,
    user,
    userProfile,
    verification,
} from '../db/schema';
import { createReport, listReportedSets } from '../reports/reports';
import { assignInNewClass } from '../testing/classes';
import { bookCredit } from '../testing/studysets';
import {
    accountDeletionSummary,
    deleteAccountData,
    hasPassword,
    isLastAdmin,
} from './delete-account';

const T0 = new Date('2026-11-01T10:00:00.000Z');
const LATER = new Date(T0.getTime() + 1e9);
const SET_A = '0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f';
const SET_B = '7d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6';
const SET_C = '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
});

afterEach(() => {
    closeDatabase(sqlite);
});

function addUser(
    id: string,
    o: { role?: string; password?: string | null; provider?: string } = {}
) {
    db.insert(user)
        .values({
            id,
            name: id,
            email: `${id}@example.com`,
            role: o.role ?? 'user',
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
    db.insert(account)
        .values({
            id: `acc-${id}-${o.provider ?? 'credential'}`,
            accountId: id,
            providerId: o.provider ?? 'credential',
            userId: id,
            password: o.provider
                ? null
                : o.password === undefined
                  ? 'hash'
                  : o.password,
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
    db.insert(session)
        .values({
            id: `sess-${id}`,
            token: `token-${id}`,
            userId: id,
            expiresAt: LATER,
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
    db.insert(userProfile)
        .values({
            userId: id,
            username: id,
            metadata: {},
            labels: [],
            updatedAt: T0,
        })
        .run();
}

function addSet(id: string, ownerId: string, o: { listed?: boolean } = {}) {
    db.insert(studyset)
        .values({
            studysetUUID: id,
            ownerId,
            title: id,
            description: '',
            favorited: false,
            cards: [],
            categories: [],
            labels: [],
            metadata: {},
            lastViewed: T0,
            createdAt: T0,
            updatedAt: T0,
            isPublic: o.listed ?? false,
            publishedAt: o.listed ? T0 : null,
        })
        .run();
}

function addMail(id: string, kind: 'password_reset' | 'invite', to: string) {
    db.insert(mailOutbox)
        .values({
            id,
            kind,
            recipient: to,
            subject: 's',
            body: 'b',
            link: 'l',
            delivery: 'outbox',
            createdAt: T0,
            expiresAt: LATER,
        })
        .run();
}

describe('deleteAccountData', () => {
    test('removes the user and everything cascading from them, and only them', () => {
        addUser('admin', { role: 'admin' });
        addUser('alice');
        addUser('bob');
        addSet(SET_A, 'alice');
        addSet(SET_B, 'alice', { listed: true });
        addSet(SET_C, 'bob');

        const result = deleteAccountData(db, 'alice');
        expect(result.status).toBe('deleted');

        const ids = (rows: { id?: string }[]) => rows.map((r) => r.id).sort();
        expect(ids(db.select().from(user).all())).toEqual(['admin', 'bob']);
        expect(
            db
                .select()
                .from(account)
                .all()
                .map((a) => a.userId)
                .sort()
        ).toEqual(['admin', 'bob']);
        expect(
            db
                .select()
                .from(session)
                .all()
                .map((s) => s.userId)
                .sort()
        ).toEqual(['admin', 'bob']);
        expect(
            db
                .select()
                .from(userProfile)
                .all()
                .map((p) => p.userId)
                .sort()
        ).toEqual(['admin', 'bob']);
        expect(
            db
                .select()
                .from(studyset)
                .all()
                .map((s) => s.studysetUUID)
        ).toEqual([SET_C]);
    });

    test('returns the ids of every owned set', () => {
        addUser('admin', { role: 'admin' });
        addUser('alice');
        addSet(SET_A, 'alice');
        addSet(SET_B, 'alice');
        const result = deleteAccountData(db, 'alice');
        expect(result.status).toBe('deleted');
        if (result.status === 'deleted') {
            expect([...result.studysetIds].sort()).toEqual(
                [SET_A, SET_B].sort()
            );
        }
    });

    test('removes their mail, reset log and reset tokens but keeps the rest', () => {
        addUser('admin', { role: 'admin' });
        addUser('alice');
        addUser('bob');
        addMail('m1', 'password_reset', 'alice@example.com');
        addMail('m2', 'invite', 'alice@example.com');
        addMail('m3', 'password_reset', 'bob@example.com');
        addMail('m4', 'invite', 'carol@example.com');
        for (const [id, recipient] of [
            ['l1', 'alice@example.com'],
            ['l2', 'bob@example.com'],
        ] as const) {
            db.insert(resetEmailLog)
                .values({ id, recipient, createdAt: T0 })
                .run();
        }
        for (const [id, value] of [
            ['v1', 'alice'],
            ['v2', 'bob'],
        ] as const) {
            db.insert(verification)
                .values({
                    id,
                    identifier: `reset-password:${id}`,
                    value,
                    expiresAt: LATER,
                    createdAt: T0,
                    updatedAt: T0,
                })
                .run();
        }
        db.insert(registrationInvite)
            .values({
                id: 'inv-email',
                tokenHash: 'h-email',
                email: 'alice@example.com',
                createdAt: T0,
                expiresAt: LATER,
            })
            .run();

        expect(deleteAccountData(db, 'alice').status).toBe('deleted');

        expect(
            db
                .select()
                .from(mailOutbox)
                .all()
                .map((m) => m.id)
                .sort()
        ).toEqual(['m3', 'm4']);
        expect(
            db
                .select()
                .from(resetEmailLog)
                .all()
                .map((r) => r.id)
        ).toEqual(['l2']);
        expect(
            db
                .select()
                .from(verification)
                .all()
                .map((v) => v.id)
        ).toEqual(['v2']);
        expect(
            db
                .select()
                .from(registrationInvite)
                .all()
                .map((i) => i.email)
        ).toEqual(['alice@example.com']);
    });

    test('keeps invites the user created, with no creator', () => {
        addUser('admin', { role: 'admin' });
        addUser('boss', { role: 'admin' });
        db.insert(registrationInvite)
            .values({
                id: 'inv',
                tokenHash: 'h',
                createdBy: 'boss',
                createdAt: T0,
                expiresAt: LATER,
            })
            .run();
        expect(deleteAccountData(db, 'boss').status).toBe('deleted');
        const invite = db.select().from(registrationInvite).get();
        expect(invite?.id).toBe('inv');
        expect(invite?.createdBy).toBeNull();
    });

    test('refuses the only admin and writes nothing', () => {
        addUser('admin', { role: 'admin' });
        addUser('alice');
        addSet(SET_A, 'admin');
        db.insert(resetEmailLog)
            .values({ id: 'l1', recipient: 'admin@example.com', createdAt: T0 })
            .run();
        expect(deleteAccountData(db, 'admin')).toEqual({
            status: 'last_admin',
        });
        expect(db.select().from(user).all()).toHaveLength(2);
        expect(db.select().from(studyset).all()).toHaveLength(1);
        expect(db.select().from(resetEmailLog).all()).toHaveLength(1);
    });

    test('lets an admin go once another admin exists', () => {
        addUser('admin', { role: 'admin' });
        addUser('second', { role: 'admin' });
        expect(deleteAccountData(db, 'admin').status).toBe('deleted');
        expect(db.select().from(user).all()).toHaveLength(1);
    });

    test('reports an unknown id', () => {
        addUser('alice');
        expect(deleteAccountData(db, 'nobody')).toEqual({
            status: 'not_found',
        });
        expect(db.select().from(user).all()).toHaveLength(1);
    });
});

describe('hasPassword and isLastAdmin', () => {
    test('hasPassword is true only for a credential account with a password', () => {
        addUser('pw');
        addUser('social', { provider: 'google' });
        addUser('empty', { password: null });
        expect(hasPassword(db, 'pw')).toBe(true);
        expect(hasPassword(db, 'social')).toBe(false);
        expect(hasPassword(db, 'empty')).toBe(false);
        expect(hasPassword(db, 'nobody')).toBe(false);
    });

    test('isLastAdmin needs an admin with no other admin', () => {
        addUser('admin', { role: 'admin' });
        addUser('alice');
        expect(isLastAdmin(db, 'admin')).toBe(true);
        expect(isLastAdmin(db, 'alice')).toBe(false);
        addUser('second', { role: 'admin' });
        expect(isLastAdmin(db, 'admin')).toBe(false);
    });
});

describe('accountDeletionSummary', () => {
    test('counts sets and listed sets, lists social providers and flags the last admin', () => {
        addUser('admin', { role: 'admin' });
        addUser('alice', { provider: 'google' });
        db.insert(account)
            .values({
                id: 'acc-alice-github',
                accountId: 'gh',
                providerId: 'github',
                userId: 'alice',
                createdAt: T0,
                updatedAt: T0,
            })
            .run();
        addSet(SET_A, 'alice');
        addSet(SET_B, 'alice', { listed: true });

        const summary = accountDeletionSummary(db, 'alice');
        expect(summary.hasPassword).toBe(false);
        expect([...summary.providers].sort()).toEqual(['github', 'google']);
        expect(summary.lastAdmin).toBe(false);
        expect(summary.studysets).toBe(2);
        expect(summary.publishedStudysets).toBe(1);

        expect(accountDeletionSummary(db, 'admin')).toEqual({
            hasPassword: true,
            providers: [],
            lastAdmin: true,
            studysets: 0,
            publishedStudysets: 0,
            handedOverStudysets: 0,
        });
    });
});

describe('deleteAccountData and classes', () => {
    test('deletes the classes the user owns and leaves the ones they joined', () => {
        addUser('alice');
        addUser('bob');
        const owned = createClass(db, 'alice', 'Alice class', T0);
        const joined = createClass(db, 'bob', 'Bob class', T0);
        joinClass(db, owned.id, 'bob', T0);
        joinClass(db, joined.id, 'alice', T0);

        expect(deleteAccountData(db, 'alice').status).toBe('deleted');

        expect(db.select({ id: classroom.id }).from(classroom).all()).toEqual([
            { id: joined.id },
        ]);
        expect(
            db
                .select({
                    classroomId: classroomMember.classroomId,
                    userId: classroomMember.userId,
                })
                .from(classroomMember)
                .all()
        ).toEqual([{ classroomId: joined.id, userId: 'bob' }]);
    });

    test("deleting a co-teacher's account keeps the class and its owner", () => {
        addUser('alice');
        addUser('carol');
        const cls = createClass(db, 'alice', 'Alice class', T0);
        db.insert(classroomMember)
            .values({
                classroomId: cls.id,
                userId: 'carol',
                role: 'co_teacher',
                joinedAt: T0,
            })
            .run();

        expect(deleteAccountData(db, 'carol').status).toBe('deleted');

        expect(db.select({ id: classroom.id }).from(classroom).all()).toEqual([
            { id: cls.id },
        ]);
        expect(
            db
                .select({
                    userId: classroomMember.userId,
                    role: classroomMember.role,
                })
                .from(classroomMember)
                .all()
        ).toEqual([{ userId: 'alice', role: 'owner' }]);
    });

    test("deleting an owner deletes their class's invites", () => {
        addUser('alice');
        const cls = createClass(db, 'alice', 'Alice class', T0);
        createClassInvite(
            db,
            cls.id,
            'alice',
            { role: 'student', expiresInDays: null, maxUses: null },
            T0
        );

        expect(deleteAccountData(db, 'alice').status).toBe('deleted');

        expect(db.select().from(classroomInvite).all()).toEqual([]);
    });

    test("deleting an invite's creator keeps the invite", () => {
        addUser('alice');
        addUser('carol');
        const cls = createClass(db, 'alice', 'Alice class', T0);
        db.insert(classroomMember)
            .values({
                classroomId: cls.id,
                userId: 'carol',
                role: 'co_teacher',
                joinedAt: T0,
            })
            .run();
        createClassInvite(
            db,
            cls.id,
            'carol',
            { role: 'student', expiresInDays: null, maxUses: null },
            T0
        );

        expect(deleteAccountData(db, 'carol').status).toBe('deleted');

        expect(
            db
                .select({ createdBy: classroomInvite.createdBy })
                .from(classroomInvite)
                .all()
        ).toEqual([{ createdBy: null }]);
    });
});

// Students' results hang off the assignment, which hangs off the set, so a
// set assigned in someone else's class goes to that class's owner (#619).
describe('deleteAccountData and sets assigned in other classes', () => {
    const NOW = new Date('2026-12-01T10:00:00.000Z');
    const FILE = (n: number) => `${SET_A}/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5${n}`;

    beforeEach(() => {
        for (const id of ['co', 'owner', 'owner2', 'student']) addUser(id);
        addSet(SET_A, 'co', { listed: true });
    });

    const assignIn = (
        classId: string,
        ownerId: string,
        o: { createdAt?: Date; shared?: boolean } = {}
    ) =>
        assignInNewClass(db, {
            classId,
            ownerId,
            coTeacherId: ownerId === 'co' ? undefined : 'co',
            studysetUUID: SET_A,
            createdBy: 'co',
            createdAt: T0,
            ...o,
        });
    const setA = () =>
        db
            .select()
            .from(studyset)
            .where(eq(studyset.studysetUUID, SET_A))
            .get();
    const remove = () => {
        const result = deleteAccountData(db, 'co', NOW);
        if (result.status !== 'deleted') throw new Error(result.status);
        return result;
    };

    test('keeps the assignment and its results under the class owner', () => {
        const assignmentId = assignIn('k1', 'owner');
        db.insert(studySession)
            .values({
                id: 's1',
                userId: 'student',
                assignmentId,
                studysetUUID: SET_A,
                mode: 'flashcards',
                totalCards: 1,
                startedAt: T0,
                receivedAt: T0,
            })
            .run();
        db.insert(studyAttempt)
            .values({
                id: 't1',
                sessionId: 's1',
                userId: 'student',
                cardUUID: 'c1',
                prompt: 'p',
                correct: true,
                answeredAt: T0,
                receivedAt: T0,
            })
            .run();
        addSet(SET_B, 'co');

        const result = remove();

        expect(result.studysetIds).toEqual([SET_B]);
        expect(result.handedOver.map((s) => s.studysetUUID)).toEqual([SET_A]);
        expect(setA()).toMatchObject({ ownerId: 'owner', username: 'owner' });
        expect(db.select().from(classroomAssignment).all()).toMatchObject([
            { id: assignmentId, createdBy: null },
        ]);
        expect(db.select().from(classroomStudyset).all()).toHaveLength(1);
        expect(db.select().from(studySession).all()).toHaveLength(1);
        expect(db.select().from(studyAttempt).all()).toHaveLength(1);
        expect(db.select().from(user).all().map((u) => u.id)).not.toContain(
            'co'
        );
    });

    test("keeps the set's textbook credits", () => {
        const credits = [bookCredit('biology-2e')];
        db.update(studyset)
            .set({ credits })
            .where(eq(studyset.studysetUUID, SET_A))
            .run();
        assignIn('k1', 'owner');

        remove();

        expect(setA()).toMatchObject({ ownerId: 'owner', credits });
    });

    test("unpublishes the set and leaves out the teacher's private parts", () => {
        const file = (n: number, association: string) => ({
            key: FILE(n),
            association,
            size: 3,
            name: 'my secret.png',
        });
        db.update(studyset)
            .set({
                title: 'Cells',
                description: 'About cells',
                categories: ['bio'],
                labels: ['mine'],
                favorited: true,
                subject: 'biology',
                featuredAt: T0,
                saveCount: 4,
                copiedFrom: SET_C,
                shareToken: '0123456789abcdef0123456789abcdef',
                revision: 7,
                metadata: { private: 'x' },
                cards: [
                    {
                        cardUUID: 'c1',
                        term: 't',
                        definition: 'd',
                        categories: ['bio'],
                        important: true,
                        notes: [{ noteUUID: 'n1', text: 'secret' }],
                        files: [
                            file(1, 'term'),
                            file(2, 'definition'),
                            file(3, 'note'),
                        ],
                    },
                ],
            })
            .run();
        assignIn('k1', 'owner');

        const { handedOver } = remove();

        const set = setA()!;
        expect(set).toMatchObject({
            title: 'Cells',
            description: 'About cells',
            categories: ['bio'],
            labels: [],
            favorited: false,
            isPublic: false,
            publishedAt: null,
            featuredAt: null,
            subject: null,
            saveCount: 0,
            copiedFrom: null,
            shareToken: null,
            revision: 8,
            createdAt: T0,
            updatedAt: NOW,
            lastViewed: NOW,
        });
        expect(set.cards).toMatchObject([
            {
                cardUUID: 'c1',
                term: 't',
                definition: 'd',
                categories: ['bio'],
                important: false,
                notes: [],
            },
        ]);
        expect(JSON.stringify(set)).not.toContain('secret');
        expect(set.metadata).not.toHaveProperty('private');
        expect(handedOver).toEqual([
            { studysetUUID: SET_A, keepKeys: new Set([FILE(1), FILE(2)]) },
        ]);
    });

    test('keeps a hidden set hidden and its open reports in the queue', () => {
        assignIn('k1', 'owner');
        createReport(db, {
            studysetUUID: SET_A,
            reporterId: 'student',
            reason: 'spam',
            details: null,
        });
        db.update(studyset).set({ hiddenAt: T0 }).run();
        remove();
        expect(setA()?.hiddenAt).toEqual(T0);
        expect(listReportedSets(db)).toMatchObject([
            { studysetUUID: SET_A, listed: false, reportCount: 1 },
        ]);
    });

    test('an open report on a set that was listed stays, as not listed', () => {
        assignIn('k1', 'owner');
        createReport(db, {
            studysetUUID: SET_A,
            reporterId: 'student',
            reason: 'spam',
            details: null,
        });
        remove();
        expect(listReportedSets(db)).toMatchObject([
            { studysetUUID: SET_A, listed: false, reportCount: 1 },
        ]);
    });

    test('deletes a set assigned only in a class the user owns', () => {
        assignIn('k1', 'co');
        const result = remove();
        expect(result.studysetIds).toEqual([SET_A]);
        expect(result.handedOver).toEqual([]);
        expect(setA()).toBeUndefined();
    });

    test('the class with the oldest assignment gets it', () => {
        assignIn('k1', 'owner', { createdAt: NOW });
        assignIn('k2', 'owner2', { createdAt: T0 });
        remove();
        expect(setA()?.ownerId).toBe('owner2');
        expect(db.select().from(classroomAssignment).all()).toHaveLength(2);
    });

    test('a class that still shares the set comes before an older one', () => {
        assignIn('k1', 'owner', { createdAt: NOW });
        assignIn('k2', 'owner2', { createdAt: T0, shared: false });
        remove();
        expect(setA()?.ownerId).toBe('owner');
    });

    test('leaves the classes that share it without assigning it', () => {
        assignIn('k1', 'owner');
        assignIn('k2', 'owner2', { createdAt: NOW });
        const other = createClass(db, 'owner2', 'Sharing only', T0);
        db.insert(classroomStudyset)
            .values({ classroomId: other.id, studysetUUID: SET_A, addedAt: T0 })
            .run();
        remove();
        expect(
            db
                .select({ id: classroomStudyset.classroomId })
                .from(classroomStudyset)
                .all()
                .map((r) => r.id)
                .sort()
        ).toEqual(['k1', 'k2']);
    });

    test('hands over a set its class no longer shares', () => {
        assignIn('k1', 'owner', { shared: false });
        remove();
        expect(setA()?.ownerId).toBe('owner');
    });

    test('the summary counts them apart from the sets that are deleted', () => {
        addSet(SET_B, 'co');
        addSet(SET_C, 'co', { listed: true });
        assignIn('k1', 'owner');
        assignIn('k2', 'owner2');
        assignInNewClass(db, {
            classId: 'k3',
            ownerId: 'co',
            studysetUUID: SET_B,
        });
        expect(accountDeletionSummary(db, 'co')).toMatchObject({
            studysets: 2,
            publishedStudysets: 1,
            handedOverStudysets: 1,
        });
        const result = remove();
        expect(result.studysetIds).toHaveLength(2);
        expect(result.handedOver).toHaveLength(1);
    });
});
