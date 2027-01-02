import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
    type BulkStudentInput,
    type ClassRole,
    JOIN_CODE_ALPHABET,
    normalizeBulkStudentRows,
    validateBulkStudentRows,
} from '@quizaroni/shared-types';
import { count, eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    account,
    classroom,
    classroomMember,
    heldUsername,
    provisionedAccount,
    teacher,
    user,
    userProfile,
} from '../db/schema';
import { isPlaceholderEmail } from '../users/placeholder-email';
import {
    createStudentAccounts,
    generateTempPassword,
    pickUsername,
    usernameBase,
} from './provisioning';

describe('normalizeBulkStudentRows', () => {
    test('trims names and usernames, and blank usernames become null', () => {
        expect(
            normalizeBulkStudentRows([
                { name: '  Ada  ', username: ' alice ' },
                { name: 'Bo', username: '   ' },
                { name: 'Cy' },
            ])
        ).toEqual([
            { name: 'Ada', username: 'alice' },
            { name: 'Bo', username: null },
            { name: 'Cy', username: null },
        ]);
    });

    test('is idempotent', () => {
        const once = normalizeBulkStudentRows([
            { name: ' A ', username: ' b ' },
        ]);
        expect(normalizeBulkStudentRows(once)).toEqual(once);
    });
});

describe('validateBulkStudentRows', () => {
    test('valid rows have no errors', () => {
        expect(
            validateBulkStudentRows([
                { name: 'Ada', username: 'ada_l' },
                { name: 'Bo', username: null },
            ])
        ).toEqual([]);
    });

    test('a blank or too long name is invalid', () => {
        expect(
            validateBulkStudentRows([
                { name: '', username: null },
                { name: 'x'.repeat(101), username: null },
                { name: 'x'.repeat(100), username: null },
            ])
        ).toEqual([
            { row: 0, field: 'name', reason: 'invalid' },
            { row: 1, field: 'name', reason: 'invalid' },
        ]);
    });

    test('a name with a control character is invalid', () => {
        expect(validateBulkStudentRows([{ name: 'a\u0007b' }])).toEqual([
            { row: 0, field: 'name', reason: 'invalid' },
        ]);
    });

    test('a malformed username is invalid', () => {
        expect(
            validateBulkStudentRows([{ name: 'Nine', username: '9abc' }])
        ).toEqual([{ row: 0, field: 'username', reason: 'invalid' }]);
    });

    test('a repeated username is a duplicate on the later row only, ignoring case', () => {
        expect(
            validateBulkStudentRows([
                { name: 'A', username: 'Alice' },
                { name: 'B', username: 'bob_b' },
                { name: 'C', username: 'alice' },
            ])
        ).toEqual([{ row: 2, field: 'username', reason: 'duplicate' }]);
    });

    test('rows without a username never clash', () => {
        expect(
            validateBulkStudentRows([
                { name: 'Sam', username: null },
                { name: 'Sam', username: null },
            ])
        ).toEqual([]);
    });
});

describe('generateTempPassword', () => {
    test('is three groups of four join-code characters', () => {
        const password = generateTempPassword();
        expect(password).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
        for (const ch of password.replaceAll('-', '')) {
            expect(JOIN_CODE_ALPHABET).toContain(ch);
        }
    });
});

describe('usernameBase', () => {
    test.each([
        ['María José', 'maria_jose'],
        ["O'Brien, Liam", 'o_brien_liam'],
        ['李雷', 'student'],
        ['9 Lives', 'student_9_lives'],
        ['Al', 'student'],
    ])('%p -> %p', (name, expected) => {
        expect(usernameBase(name)).toBe(expected);
    });

    test('a long name is cut to 28 characters and never ends in _', () => {
        const base = usernameBase(
            `${'a'.repeat(27)} bcdefghijklmnopqrstuvwxyz`
        );
        expect(base).toBe('a'.repeat(27));
        expect(usernameBase('x'.repeat(60))).toHaveLength(28);
    });
});

describe('pickUsername', () => {
    test('adds the first free numeric suffix', () => {
        const taken = new Set(['sam', 'sam2']);
        expect(pickUsername('sam', (u) => taken.has(u))).toBe('sam3');
        expect(pickUsername('kim', (u) => taken.has(u))).toBe('kim');
    });

    test('stays within 32 characters', () => {
        const base = 'y'.repeat(32);
        const picked = pickUsername(base, (u) => u === base);
        expect(picked).toHaveLength(32);
        expect(picked.endsWith('2')).toBe(true);
    });
});

describe('createStudentAccounts', () => {
    const T0 = new Date('2026-12-01T10:00:00.000Z');
    let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
    let db: Db;
    let hashed: string[];
    let counter: number;

    const deps = () => ({
        hash: async (p: string) => {
            hashed.push(p);
            return `h:${p}`;
        },
        password: () => `pw-${++counter}`,
        now: T0,
    });

    beforeEach(() => {
        ({ sqlite, db } = openMemoryDatabase());
        hashed = [];
        counter = 0;
        for (const id of ['owner', 'co', 'student', 'stranger']) {
            db.insert(user)
                .values({
                    id,
                    name: id,
                    email: `${id}@example.com`,
                    createdAt: T0,
                    updatedAt: T0,
                })
                .run();
        }
        for (const id of ['owner', 'co']) {
            db.insert(teacher)
                .values({
                    userId: id,
                    status: 'approved',
                    requestedAt: T0,
                    decidedAt: T0,
                })
                .run();
        }
        db.insert(classroom)
            .values({
                id: 'c1',
                name: 'c1',
                joinCode: 'AAAAAAAA',
                createdAt: T0,
            })
            .run();
        addMember('owner', 'owner');
        addMember('co', 'co_teacher');
        addMember('student', 'student');
    });
    afterEach(() => {
        closeDatabase(sqlite);
    });

    function addMember(userId: string, role: ClassRole): void {
        db.insert(classroomMember)
            .values({ classroomId: 'c1', userId, role, joinedAt: T0 })
            .run();
    }

    function giveUsername(userId: string, username: string): void {
        db.insert(userProfile)
            .values({
                userId,
                username,
                metadata: {},
                labels: [],
                updatedAt: T0,
            })
            .run();
    }

    const create = (rows: BulkStudentInput[], actor = 'owner') =>
        createStudentAccounts(db, 'c1', actor, rows, deps());

    const studentCount = () =>
        db
            .select({ n: count() })
            .from(classroomMember)
            .where(eq(classroomMember.role, 'student'))
            .get()!.n;

    test('creates an account, profile, membership and record per row', async () => {
        const result = await create([
            { name: 'Ada Lovelace', username: 'ada_l' },
            { name: ' Bo Diddley ' },
        ]);
        if (typeof result !== 'object' || result.status !== 'created') {
            throw new Error(`unexpected ${JSON.stringify(result)}`);
        }
        expect(
            result.students.map((s) => [s.name, s.username, s.password])
        ).toEqual([
            ['Ada Lovelace', 'ada_l', 'pw-1'],
            ['Bo Diddley', 'bo_diddley', 'pw-2'],
        ]);
        expect(hashed).toEqual(['pw-1', 'pw-2']);
        for (const s of result.students) {
            const row = db
                .select()
                .from(user)
                .where(eq(user.id, s.userId))
                .get()!;
            expect(row.mustChangePassword).toBe(true);
            expect(isPlaceholderEmail(row.email)).toBe(true);
            const acct = db
                .select()
                .from(account)
                .where(eq(account.userId, s.userId))
                .get()!;
            expect(acct.providerId).toBe('credential');
            expect(acct.accountId).toBe(s.userId);
            expect(acct.password).toBe(`h:${s.password}`);
            const record = db
                .select()
                .from(provisionedAccount)
                .where(eq(provisionedAccount.userId, s.userId))
                .get()!;
            expect(record).toMatchObject({
                classroomId: 'c1',
                createdBy: 'owner',
            });
        }
        expect(studentCount()).toBe(3);
    });

    test('a taken username is reported, ignoring case, and nothing is created', async () => {
        giveUsername('stranger', 'Ada_L');
        const result = await create([
            { name: 'Bo' },
            { name: 'Ada', username: 'ada_l' },
        ]);
        expect(result).toEqual({
            status: 'invalid',
            errors: [{ row: 1, field: 'username', reason: 'taken' }],
        });
        expect(hashed).toEqual([]);
        expect(studentCount()).toBe(1);
    });

    test('a reserved or held username is reported as taken', async () => {
        db.insert(heldUsername)
            .values({ name: 'old_name', userId: 'stranger', createdAt: T0 })
            .run();
        const result = await create([
            { name: 'A', username: 'Support' },
            { name: 'B', username: 'OLD_name' },
        ]);
        expect(result).toEqual({
            status: 'invalid',
            errors: [
                { row: 0, field: 'username', reason: 'taken' },
                { row: 1, field: 'username', reason: 'taken' },
            ],
        });
        expect(studentCount()).toBe(1);
    });

    test('a generated username skips a reserved one', async () => {
        const result = await create([{ name: 'Admin' }]);
        expect(
            typeof result === 'object' && result.status === 'created'
                ? result.students.map((s) => s.username)
                : result
        ).toEqual(['admin2']);
    });

    test('a duplicate username in the file is reported', async () => {
        const result = await create([
            { name: 'A', username: 'same_one' },
            { name: 'B', username: 'Same_One' },
        ]);
        expect(result).toEqual({
            status: 'invalid',
            errors: [{ row: 1, field: 'username', reason: 'duplicate' }],
        });
        expect(studentCount()).toBe(1);
    });

    test('two students with the same name get different usernames', async () => {
        const result = await create([{ name: 'Sam Lee' }, { name: 'Sam Lee' }]);
        expect(
            typeof result === 'object' && result.status === 'created'
                ? result.students.map((s) => s.username)
                : result
        ).toEqual(['sam_lee', 'sam_lee2']);
    });

    test('a generated username never takes one a later row supplies', async () => {
        const result = await create([
            { name: 'Sam Lee' },
            { name: 'X', username: 'sam_lee' },
        ]);
        expect(
            typeof result === 'object' && result.status === 'created'
                ? result.students.map((s) => s.username)
                : result
        ).toEqual(['sam_lee2', 'sam_lee']);
    });

    test('a generated username skips one already taken', async () => {
        giveUsername('stranger', 'sam_lee');
        const result = await create([{ name: 'Sam Lee' }]);
        expect(
            typeof result === 'object' && result.status === 'created'
                ? result.students.map((s) => s.username)
                : result
        ).toEqual(['sam_lee2']);
    });

    test('usernames are trimmed and a blank one is generated', async () => {
        const result = await create([
            { name: 'Sam X', username: '  sam_x ' },
            { name: 'Kim', username: '   ' },
        ]);
        expect(
            typeof result === 'object' && result.status === 'created'
                ? result.students.map((s) => s.username)
                : result
        ).toEqual(['sam_x', 'kim']);
    });

    test('a co-teacher may create accounts', async () => {
        const result = await create([{ name: 'Kim' }], 'co');
        expect(typeof result === 'object' && result.status).toBe('created');
    });

    test('students, strangers, archived classes and unapproved teachers are refused', async () => {
        expect(await create([{ name: 'Kim' }], 'student')).toBe('forbidden');
        expect(await create([{ name: 'Kim' }], 'stranger')).toBe('not_member');
        db.delete(teacher).where(eq(teacher.userId, 'owner')).run();
        expect(await create([{ name: 'Kim' }], 'owner')).toBe('forbidden');
        db.update(classroom)
            .set({ archivedAt: T0 })
            .where(eq(classroom.id, 'c1'))
            .run();
        expect(await create([{ name: 'Kim' }], 'co')).toBe('archived');
        expect(studentCount()).toBe(1);
        expect(hashed).toEqual([]);
    });
});
