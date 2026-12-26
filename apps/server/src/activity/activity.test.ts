import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { ActivityRow } from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomActivity,
    classroomMember,
    classroomStudyset,
    studyset,
    user,
} from '../db/schema';
import {
    clearLeaderboardEntry,
    getLeaderboard,
    joinLeaderboard,
    setLeaderboardEnabled,
} from '../classes/leaderboard';
import { leaveClass } from '../classes/members';
import {
    ACTIVITY_ROWS_PER_DAY_MAX,
    activityScope,
    recordActivity,
} from './activity';

type Opened = ReturnType<typeof openMemoryDatabase>;
let opened: Opened;
let db: Db;

const NOW = new Date('2026-12-23T12:00:00Z');
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const SESSION = '00000000-0000-4000-8000-000000000001';
const sessionId = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function addUser(id: string) {
    db.insert(user)
        .values({
            id,
            name: id,
            email: `${id}@example.com`,
            createdAt: NOW,
            updatedAt: NOW,
        })
        .run();
}

function addSet(id: string, cards = 10) {
    db.insert(studyset)
        .values({
            studysetUUID: id,
            ownerId: 'teacher',
            title: id,
            description: '',
            favorited: false,
            cards: Array.from({ length: cards }, (_, i) => ({
                cardUUID: `${i}`,
            })),
            categories: [],
            labels: [],
            metadata: {},
            lastViewed: NOW,
            createdAt: NOW,
            updatedAt: NOW,
        })
        .run();
}

function addClass(id: string, sets: string[]) {
    db.insert(classroom)
        .values({ id, name: id, joinCode: id, createdAt: ago(30 * DAY) })
        .run();
    db.insert(classroomMember)
        .values([
            {
                classroomId: id,
                userId: 'teacher',
                role: 'owner',
                joinedAt: NOW,
            },
            { classroomId: id, userId: 'ada', role: 'student', joinedAt: NOW },
            { classroomId: id, userId: 'ben', role: 'student', joinedAt: NOW },
        ])
        .run();
    for (const studysetUUID of sets) {
        db.insert(classroomStudyset)
            .values({ classroomId: id, studysetUUID, addedAt: NOW })
            .run();
    }
}

const row = (o: Partial<ActivityRow> = {}): ActivityRow => ({
    sessionId: SESSION,
    userId: 'ada',
    studysetUUID: 'set',
    localDay: '2026-12-23',
    startedAt: ago(10 * MIN).toISOString(),
    endedAt: ago(5 * MIN).toISOString(),
    activeSeconds: 200,
    cards: 6,
    completed: false,
    ...o,
});

const send = (rows: unknown[], o: { sentAt?: Date; as?: string } = {}) =>
    recordActivity(
        db,
        o.as ?? 'ada',
        { rows, sentAt: (o.sentAt ?? NOW).toISOString() },
        NOW
    );
const stored = () => db.select().from(classroomActivity).all();
const board = (
    metric: 'days' | 'time' | 'sessions' | 'cards',
    o: { monday?: string; studysetUUID?: string; classId?: string } = {}
) =>
    getLeaderboard(db, o.classId ?? 'bio', 'ada', { metric, ...o })?.you?.value;

beforeEach(() => {
    opened = openMemoryDatabase();
    db = opened.db;
    for (const id of ['teacher', 'ada', 'ben']) addUser(id);
    addSet('set');
    addSet('other');
    addSet('private');
    addClass('bio', ['set', 'other']);
    joinLeaderboard(db, 'bio', 'ada', ago(20 * DAY));
});

afterEach(() => closeDatabase(opened.sqlite));

describe('what counts', () => {
    test('stores study of a shared set', () => {
        expect(send([row()])).toEqual(['stored']);
        expect(stored()).toHaveLength(1);
    });

    test('nothing before joining, or from someone who has not joined', () => {
        const early = ago(21 * DAY);
        expect(
            send([
                row({
                    startedAt: early.toISOString(),
                    endedAt: early.toISOString(),
                    localDay: early.toISOString().slice(0, 10),
                }),
            ])
        ).toEqual(['ignored']);
        expect(send([row({ userId: 'ben' })], { as: 'ben' })).toEqual([
            'ignored',
        ]);
        expect(stored()).toEqual([]);
    });

    test('nothing for a set the class does not share', () => {
        expect(send([row({ studysetUUID: 'private' })])).toEqual(['ignored']);
    });

    test('nothing while the board is off or the class archived', () => {
        setLeaderboardEnabled(db, 'bio', 'teacher', false);
        expect(send([row()])).toEqual(['ignored']);
        expect(activityScope(db, 'ada').sets).toEqual([]);
        setLeaderboardEnabled(db, 'bio', 'teacher', true);
        db.update(classroom).set({ archivedAt: NOW }).run();
        expect(send([row()])).toEqual(['ignored']);
    });

    test('a set shared by two classes counts in each one joined', () => {
        addClass('chem', ['set']);
        send([row()]);
        expect(stored().map((r) => r.classroomId)).toEqual(['bio']);
        joinLeaderboard(db, 'chem', 'ada', ago(DAY));
        send([row()]);
        expect(
            stored()
                .map((r) => r.classroomId)
                .sort()
        ).toEqual(['bio', 'chem']);
    });

    test('the scope lists each set once, with the earliest join', () => {
        addClass('chem', ['set']);
        joinLeaderboard(db, 'chem', 'ada', ago(DAY));
        const { sets } = activityScope(db, 'ada', NOW);
        expect(
            sets.sort((a, b) => a.studysetUUID.localeCompare(b.studysetUUID))
        ).toEqual([
            { studysetUUID: 'other', joinedAt: ago(20 * DAY).toISOString() },
            { studysetUUID: 'set', joinedAt: ago(20 * DAY).toISOString() },
        ]);
        expect(activityScope(db, 'ben').sets).toEqual([]);
    });
});

describe('bad rows', () => {
    test('are refused one by one', () => {
        expect(
            send([
                row({ userId: 'ben' }),
                { nope: true },
                row({ cards: -1 }),
                row({ localDay: '2026-02-30' }),
                row(),
            ])
        ).toEqual(['invalid', 'invalid', 'invalid', 'invalid', 'stored']);
    });

    test('times that run backwards or past the upload are refused', () => {
        expect(
            send([
                row({ endedAt: ago(20 * MIN).toISOString() }),
                row({ endedAt: ago(-10 * MIN).toISOString() }),
            ])
        ).toEqual(['invalid', 'invalid']);
    });

    test('a day in another week is refused, a neighbouring one is not', () => {
        expect(
            send([
                row({ localDay: '2026-12-30' }),
                row({ localDay: '2026-12-21' }),
                row({ localDay: '2026-12-24' }),
            ])
        ).toEqual(['invalid', 'invalid', 'stored']);
    });

    test('caps cards at the set and time at what passed', () => {
        send([row({ cards: 500, activeSeconds: 999_999 })]);
        // Five minutes from first to last answer, plus one two-minute gap.
        expect(stored()[0]).toMatchObject({ cards: 10, activeSeconds: 420 });
    });

    test('limits new rows per day, and still updates known ones', () => {
        const rows = Array.from({ length: ACTIVITY_ROWS_PER_DAY_MAX }, (_, i) =>
            row({ sessionId: sessionId(i + 1) })
        );
        expect(new Set(send(rows))).toEqual(new Set(['stored']));
        expect(send([row({ sessionId: sessionId(999) })])).toEqual(['ignored']);
        expect(send([row({ cards: 8 })])).toEqual(['stored']);
    });

    test('a known session cannot switch sets', () => {
        send([row()]);
        expect(send([row({ studysetUUID: 'other' })])).toEqual(['ignored']);
    });
});

describe('clocks', () => {
    test.each([
        ['fast', 3 * DAY],
        ['slow', -3 * DAY],
    ])('a %s device clock is corrected', (_, skew) => {
        const at = (ms: number) => new Date(ago(ms).getTime() + skew);
        const sent = [
            row({
                startedAt: at(10 * MIN).toISOString(),
                endedAt: at(5 * MIN).toISOString(),
            }),
        ];
        expect(send(sent, { sentAt: at(0) })).toEqual(['stored']);
    });
});

describe('resending', () => {
    test('counts once, and an older row never lowers a score', () => {
        send([row({ cards: 9, completed: true })]);
        send([row({ cards: 6, activeSeconds: 10, completed: false })]);
        expect(stored()).toHaveLength(1);
        expect(stored()[0]).toMatchObject({
            cards: 9,
            activeSeconds: 200,
            completed: true,
        });
    });
});

describe('scores', () => {
    const day = (localDay: string, o: Partial<ActivityRow> = {}) =>
        row({
            localDay,
            startedAt: `${localDay}T10:00:00.000Z`,
            endedAt: `${localDay}T10:05:00.000Z`,
            ...o,
        });

    test('a session over two days counts on both, and finishes once', () => {
        send([
            day('2026-12-20', { cards: 6 }),
            day('2026-12-21', { cards: 2, completed: true }),
        ]);
        expect(board('cards')).toBe(8);
        // Two cards aren't a day of study.
        expect(board('days')).toBe(1);
        expect(board('sessions')).toBe(1);
        // This week holds only the Monday, where the session ended.
        const monday = '2026-12-21';
        expect(board('cards', { monday })).toBe(2);
        expect(board('days', { monday })).toBeUndefined();
        expect(board('sessions', { monday })).toBe(1);
    });

    test('small sessions add up to a day but not to a session', () => {
        send([
            row({ cards: 3, completed: true }),
            row({ sessionId: sessionId(2), cards: 3, completed: true }),
        ]);
        expect(board('days')).toBe(1);
        expect(board('sessions')).toBeUndefined();
        // 400 seconds.
        expect(board('time')).toBe(6);
    });

    test('filters by set, only one the class shares', () => {
        send([
            row(),
            row({ sessionId: sessionId(2), studysetUUID: 'other', cards: 9 }),
        ]);
        expect(board('cards', { studysetUUID: 'other' })).toBe(9);
        expect(board('cards')).toBe(15);
        expect(
            getLeaderboard(db, 'bio', 'ada', {
                metric: 'cards',
                studysetUUID: 'private',
            })
        ).toBeNull();
    });

    test('keep points from a set that was deleted', () => {
        send([row()]);
        db.delete(studyset).where(eq(studyset.studysetUUID, 'set')).run();
        expect(board('cards')).toBe(6);
    });
});

describe('leaving', () => {
    beforeEach(() => {
        addClass('chem', ['set']);
        joinLeaderboard(db, 'chem', 'ada', ago(DAY));
        send([row()]);
        expect(stored()).toHaveLength(2);
    });
    const left = () => stored().map((r) => r.classroomId);

    test('the board deletes that class only', () => {
        clearLeaderboardEntry(db, 'bio', 'ada');
        expect(left()).toEqual(['chem']);
    });

    test('the class deletes it', () => {
        leaveClass(db, 'bio', 'ada');
        expect(left()).toEqual(['chem']);
    });

    test('the account deletes everything', () => {
        db.delete(user).where(eq(user.id, 'ada')).run();
        expect(stored()).toEqual([]);
    });
});
