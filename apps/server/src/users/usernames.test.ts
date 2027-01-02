import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import {
    heldUsername,
    publicProfile,
    studyset,
    user,
    userProfile,
} from '../db/schema';
import { addListedSet, addUser, openTestDb, T0 } from '../testing/studysets';
import { deleteAccountData } from './delete-account';
import { updateUsername } from './profile';
import { RESERVED_USERNAMES, usernameTaken } from './usernames';

let db: Db;
let close: () => void;

beforeEach(() => {
    ({ db, close } = openTestDb());
});

afterEach(() => close());

// A profile that has been public, which is what makes old names held.
const hadProfile = (userId: string) =>
    db
        .insert(publicProfile)
        .values({
            userId,
            firstEnabledAt: T0,
            about: '',
            pinnedSets: [],
            updatedAt: T0,
        })
        .run();

const block = (name: string, userId: string | null = null) =>
    db
        .insert(heldUsername)
        .values({ name, userId, blocked: true, createdAt: T0 })
        .run();

const rename = (userId: string, name: string) =>
    updateUsername(db, userId, name).status;

const held = () =>
    db
        .select({
            name: heldUsername.name,
            userId: heldUsername.userId,
            blocked: heldUsername.blocked,
        })
        .from(heldUsername)
        .orderBy(asc(heldUsername.id))
        .all();

const heldNames = () => held().map((row) => row.name);

const nameOf = (userId: string) =>
    db
        .select({ username: userProfile.username })
        .from(userProfile)
        .where(eq(userProfile.userId, userId))
        .get()?.username;

describe('reserved names', () => {
    test.each([...RESERVED_USERNAMES])('%s is taken, in any case', (name) => {
        addUser(db, 'ada', 'ada');
        expect(rename('ada', name)).toBe('taken');
        expect(rename('ada', name.toUpperCase())).toBe('taken');
        expect(nameOf('ada')).toBe('ada');
    });

    test('a longer name that contains one is free', () => {
        addUser(db, 'ada');
        expect(rename('ada', 'admin_ada')).toBe('ok');
    });

    test('an admin may have one', () => {
        addUser(db, 'root');
        db.update(user).set({ role: 'admin' }).where(eq(user.id, 'root')).run();
        expect(rename('root', 'admin')).toBe('ok');
    });

    test('an account that already has one keeps it and can come back to it', () => {
        addUser(db, 'q', 'quizaroni');
        hadProfile('q');
        expect(rename('q', 'Quizaroni')).toBe('ok');
        expect(rename('q', 'pasta')).toBe('ok');
        expect(rename('q', 'quizaroni')).toBe('ok');
        expect(heldNames()).toEqual(['pasta']);
    });
});

describe('held names', () => {
    test('a rename frees the old name if the profile was never on', () => {
        addUser(db, 'ada', 'turtles');
        addUser(db, 'bob');
        expect(rename('ada', 'pasta')).toBe('ok');
        expect(held()).toEqual([]);
        expect(rename('bob', 'turtles')).toBe('ok');
    });

    test('a profile saved but never turned on holds nothing', () => {
        addUser(db, 'ada', 'turtles');
        hadProfile('ada');
        db.update(publicProfile).set({ firstEnabledAt: null }).run();
        expect(rename('ada', 'pasta')).toBe('ok');
        expect(held()).toEqual([]);
    });

    test('once it was on, only the owner can have the old name back', () => {
        addUser(db, 'ada', 'turtles');
        addUser(db, 'bob', 'bob');
        hadProfile('ada');
        expect(rename('ada', 'pasta')).toBe('ok');
        expect(rename('bob', 'TURTLES')).toBe('taken');
        expect(nameOf('bob')).toBe('bob');
        expect(rename('ada', 'turtles')).toBe('ok');
    });

    test('A to B to A to C leaves B and A held', () => {
        addUser(db, 'ada', 'aaa');
        hadProfile('ada');
        expect(rename('ada', 'bbb')).toBe('ok');
        expect(heldNames()).toEqual(['aaa']);
        expect(rename('ada', 'AAA')).toBe('ok');
        expect(heldNames()).toEqual(['bbb']);
        expect(rename('ada', 'ccc')).toBe('ok');
        expect(heldNames().sort()).toEqual(['AAA', 'bbb']);
    });

    test('only the last three are held, oldest freed first', () => {
        addUser(db, 'ada', 'one');
        addUser(db, 'bob');
        hadProfile('ada');
        for (const name of ['two', 'three', 'four', 'five']) {
            expect(rename('ada', name)).toBe('ok');
        }
        expect(heldNames()).toEqual(['two', 'three', 'four']);
        expect(rename('bob', 'one')).toBe('ok');
        expect(rename('bob', 'two')).toBe('taken');
    });

    test('a change of letter case holds nothing', () => {
        addUser(db, 'ada', 'turtles');
        hadProfile('ada');
        expect(rename('ada', 'Turtles')).toBe('ok');
        expect(held()).toEqual([]);
        expect(nameOf('ada')).toBe('Turtles');
    });

    test('a refused rename holds nothing', () => {
        addUser(db, 'ada', 'turtles');
        addUser(db, 'bob', 'bob');
        hadProfile('ada');
        expect(rename('ada', 'Bob')).toBe('taken');
        expect(held()).toEqual([]);
        expect(nameOf('ada')).toBe('turtles');
    });

    test('a first username holds nothing', () => {
        addUser(db, 'ada');
        hadProfile('ada');
        expect(rename('ada', 'turtles')).toBe('ok');
        expect(held()).toEqual([]);
    });
});

describe('blocked names', () => {
    test('nobody can choose one, its former owner and admins included', () => {
        addUser(db, 'ada', 'ada');
        addUser(db, 'root');
        db.update(user).set({ role: 'admin' }).where(eq(user.id, 'root')).run();
        block('principal', 'ada');
        expect(rename('ada', 'Principal')).toBe('taken');
        expect(rename('root', 'principal')).toBe('taken');
    });

    test('its owner keeps it, and once given up it stays blocked', () => {
        addUser(db, 'ada', 'principal');
        hadProfile('ada');
        block('principal', 'ada');
        expect(rename('ada', 'Principal')).toBe('ok');
        expect(rename('ada', 'ada')).toBe('ok');
        expect(held()).toEqual([
            { name: 'principal', userId: 'ada', blocked: true },
        ]);
        expect(rename('ada', 'principal')).toBe('taken');
    });

    test("it doesn't count toward the three held ones", () => {
        addUser(db, 'ada', 'one');
        hadProfile('ada');
        block('bad', 'ada');
        for (const name of ['two', 'three', 'four', 'five']) {
            expect(rename('ada', name)).toBe('ok');
        }
        expect(heldNames()).toEqual(['bad', 'two', 'three', 'four']);
    });
});

describe('deleting the account', () => {
    test('frees its held names and keeps the blocked ones', () => {
        addUser(db, 'ada', 'turtles');
        addUser(db, 'bob');
        hadProfile('ada');
        block('principal', 'ada');
        expect(rename('ada', 'pasta')).toBe('ok');
        expect(deleteAccountData(db, 'ada').status).toBe('deleted');
        expect(held()).toEqual([
            { name: 'principal', userId: null, blocked: true },
        ]);
        expect(rename('bob', 'principal')).toBe('taken');
        expect(rename('bob', 'turtles')).toBe('ok');
        expect(rename('bob', 'pasta')).toBe('ok');
    });

    test('a name taken down, given up and then left behind stays blocked', () => {
        addUser(db, 'ada', 'principal');
        addUser(db, 'bob');
        hadProfile('ada');
        block('principal', 'ada');
        expect(rename('ada', 'ada')).toBe('ok');
        expect(deleteAccountData(db, 'ada').status).toBe('deleted');
        expect(rename('bob', 'principal')).toBe('taken');
        expect(rename('bob', 'ada')).toBe('ok');
    });

    test("leaves other people's held names alone", () => {
        addUser(db, 'ada', 'turtles');
        addUser(db, 'bob', 'bob');
        hadProfile('ada');
        expect(rename('ada', 'pasta')).toBe('ok');
        expect(deleteAccountData(db, 'bob').status).toBe('deleted');
        expect(heldNames()).toEqual(['turtles']);
    });
});

test('usernameTaken covers names in use, held, blocked and reserved', () => {
    addUser(db, 'ada', 'turtles');
    hadProfile('ada');
    rename('ada', 'pasta');
    block('principal');
    for (const name of ['Pasta', 'Turtles', 'Principal', 'Admin']) {
        expect(usernameTaken(db, name)).toBe(true);
    }
    expect(usernameTaken(db, 'free_name')).toBe(false);
});

test('a rename still changes the author on the sets', () => {
    addUser(db, 'ada', 'turtles');
    hadProfile('ada');
    const id = addListedSet(db, 'ada');
    rename('ada', 'pasta');
    expect(
        db
            .select({ username: studyset.username })
            .from(studyset)
            .where(eq(studyset.studysetUUID, id))
            .get()?.username
    ).toBe('pasta');
});
