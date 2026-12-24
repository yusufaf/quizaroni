import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import { FixedWindowLimiter } from '../http/rate-limit';
import {
    addListedSet,
    addUser,
    openTestDb,
    rowOf,
    SET_ID,
    T0,
    T1,
    T2,
    write,
} from '../testing/studysets';
import {
    type PublishLimits,
    type PublishResult,
    publishStudyset,
    unpublishStudyset,
} from './publishing';
import { createStudyset } from './store';

let current: ReturnType<typeof openTestDb> | undefined;

function freshDb(): Db {
    current = openTestDb();
    return current.db;
}

afterEach(() => {
    current?.close();
    current = undefined;
});

const CARDS = Array.from({ length: 4 }, (_, i) => ({
    cardUUID: `c${i}`,
    term: `t${i}`,
    definition: `d${i}`,
}));

function setup() {
    const db = freshDb();
    const a = addUser(db, 'a');
    const b = addUser(db, 'b');
    const r = createStudyset(
        db,
        a,
        { studysetUUID: SET_ID, write: write({ cards: CARDS }) },
        T0
    );
    if (r.status !== 'ok') throw new Error(r.status);
    return { db, a, b };
}

describe('publishStudyset', () => {
    test('the first publish sets the subject and keeps its time', () => {
        const { db, a } = setup();
        expect(publishStudyset(db, a, SET_ID, 'science', T1).status).toBe('ok');
        expect(rowOf(db, SET_ID)).toMatchObject({
            isPublic: true,
            subject: 'science',
            publishedAt: T1,
            updatedAt: T1,
        });
        publishStudyset(db, a, SET_ID, 'math', T2);
        expect(rowOf(db, SET_ID)).toMatchObject({
            subject: 'math',
            publishedAt: T1,
        });
    });

    test('a hidden set is refused and left alone', () => {
        const { db, a } = setup();
        db.update(studyset)
            .set({ hiddenAt: T0 })
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();
        const before = rowOf(db, SET_ID);
        expect(publishStudyset(db, a, SET_ID, 'science')).toEqual({
            status: 'refused',
            errors: [{ code: 'hidden' }],
        });
        expect(rowOf(db, SET_ID)).toEqual(before);
    });

    test("another owner's set is not found", () => {
        const { db, b } = setup();
        const before = rowOf(db, SET_ID);
        expect(publishStudyset(db, b, SET_ID, 'science')).toEqual({
            status: 'not_found',
        });
        expect(rowOf(db, SET_ID)).toEqual(before);
    });
});

describe('publish limits', () => {
    const limits = (maxPublished: number, perHour = 100): PublishLimits => ({
        maxPublished,
        perHour: new FixedWindowLimiter({ windowMs: 60_000, max: perHour }),
    });
    const publish = (
        db: Db,
        owner: string,
        id: string,
        l: PublishLimits,
        subject = 'science'
    ) => publishStudyset(db, owner, id, subject, T2, l);
    const tooMany = (max: number): PublishResult => ({
        status: 'refused',
        errors: [{ code: 'tooManyPublished', max }],
    });

    test('at the cap a new set is refused and left alone', () => {
        const { db, a } = setup();
        addListedSet(db, a);
        const before = rowOf(db, SET_ID);
        expect(publish(db, a, SET_ID, limits(1))).toEqual(tooMany(1));
        expect(rowOf(db, SET_ID)).toEqual(before);
        expect(publish(db, a, SET_ID, limits(2)).status).toBe('ok');
    });

    test('at the cap a listed set can still change subject', () => {
        const { db, a } = setup();
        const listed = addListedSet(db, a);
        expect(publish(db, a, listed, limits(1), 'math').status).toBe('ok');
        expect(rowOf(db, listed)?.subject).toBe('math');
    });

    test('unpublishing a set makes room', () => {
        const { db, a } = setup();
        const listed = addListedSet(db, a);
        unpublishStudyset(db, a, listed);
        expect(publish(db, a, SET_ID, limits(1)).status).toBe('ok');
    });

    test('0 means no cap', () => {
        const { db, a } = setup();
        addListedSet(db, a);
        expect(publish(db, a, SET_ID, limits(0)).status).toBe('ok');
    });

    test("other owners' sets and hidden sets don't count", () => {
        const { db, a, b } = setup();
        addListedSet(db, b);
        addListedSet(db, a, { hiddenAt: T1 });
        expect(publish(db, a, SET_ID, limits(1)).status).toBe('ok');
    });

    test('an account over the cap keeps its sets but adds none', () => {
        const { db, a } = setup();
        const listed = [addListedSet(db, a), addListedSet(db, a)];
        expect(publish(db, a, SET_ID, limits(1))).toEqual(tooMany(1));
        for (const id of listed) expect(rowOf(db, id)?.isPublic).toBe(true);
    });

    test('over the hourly limit a new set is refused and left alone', () => {
        const { db, a, b } = setup();
        const l = limits(0, 1);
        l.perHour.take(a);
        const before = rowOf(db, SET_ID);
        expect(publish(db, a, SET_ID, l)).toEqual({
            status: 'rate_limited',
            retryAfterSeconds: expect.any(Number),
        });
        expect(rowOf(db, SET_ID)).toEqual(before);
        expect(l.perHour.peek(b).ok).toBe(true);
    });

    test('only a set new to Explore uses an hourly slot', () => {
        const { db, a } = setup();
        const listed = addListedSet(db, a);
        const l = limits(1, 1);
        expect(publish(db, a, SET_ID, l, 'astrology').status).toBe('refused');
        expect(publish(db, a, SET_ID, l)).toEqual(tooMany(1));
        expect(publish(db, a, listed, l, 'math').status).toBe('ok');
        expect(l.perHour.peek(a).ok).toBe(true);
        unpublishStudyset(db, a, listed);
        expect(publish(db, a, SET_ID, l).status).toBe('ok');
        expect(l.perHour.peek(a).ok).toBe(false);
    });
});

describe('unpublishStudyset', () => {
    test('clears public and featured, keeps subject and publish time', () => {
        const { db, a } = setup();
        publishStudyset(db, a, SET_ID, 'science', T1);
        db.update(studyset)
            .set({ featuredAt: T1 })
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();
        expect(unpublishStudyset(db, a, SET_ID, T2).status).toBe('ok');
        expect(rowOf(db, SET_ID)).toMatchObject({
            isPublic: false,
            featuredAt: null,
            subject: 'science',
            publishedAt: T1,
        });
    });

    test('works on a hidden set', () => {
        const { db, a } = setup();
        publishStudyset(db, a, SET_ID, 'science', T1);
        db.update(studyset)
            .set({ hiddenAt: T1 })
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();
        expect(unpublishStudyset(db, a, SET_ID).status).toBe('ok');
    });
});
