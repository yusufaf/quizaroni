import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset, studysetReport, user } from '../db/schema';
import { unpublishStudyset } from '../studysets/publishing';
import {
    addListedSet,
    addUser,
    openTestDb,
    T0,
    T1,
    T2,
} from '../testing/studysets';
import { placeholderEmail } from '../users/placeholder-email';
import { createReport, deleteReports, listReportedSets } from './reports';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

let current: ReturnType<typeof openTestDb> | undefined;
afterEach(() => {
    current?.close();
    current = undefined;
});

function db(): Db {
    current = openTestDb();
    return current.db;
}

function report(
    d: Db,
    studysetUUID: string,
    reporterId: string,
    o: Partial<Parameters<typeof createReport>[1]> = {},
    now = T2
) {
    return createReport(
        d,
        { studysetUUID, reporterId, reason: 'spam', details: null, ...o },
        now
    );
}

const rows = (d: Db) => d.select().from(studysetReport).all();

describe('createReport', () => {
    test('stores a report on a listed set', () => {
        const d = db();
        const id = addListedSet(d, addUser(d, 'owner'), { title: 'Bones' });
        const reporterId = addUser(d, 'r1');
        expect(
            report(d, id, reporterId, { reason: 'copyright', details: 'p. 3' })
        ).toEqual({
            status: 'created',
            firstOpen: true,
            studysetUUID: id,
            title: 'Bones',
        });
        expect(rows(d)).toEqual([
            {
                studysetUUID: id,
                reporterId,
                reason: 'copyright',
                details: 'p. 3',
                createdAt: T2,
            },
        ]);
    });

    test.each([
        ['private', { isPublic: false }],
        ['never published', { publishedAt: null }],
        ['hidden', { hiddenAt: T1 }],
    ])('a %s set is not_found', (_name, change) => {
        const d = db();
        const id = addListedSet(d, addUser(d, 'owner'), change);
        expect(report(d, id, addUser(d, 'r1'))).toEqual({
            status: 'not_found',
        });
        expect(rows(d)).toEqual([]);
    });

    test('an unknown set is not_found', () => {
        const d = db();
        expect(report(d, UNKNOWN_ID, addUser(d, 'r1'))).toEqual({
            status: 'not_found',
        });
    });

    test('refuses the owner', () => {
        const d = db();
        const owner = addUser(d, 'owner');
        const id = addListedSet(d, owner);
        expect(report(d, id, owner)).toEqual({ status: 'own_set' });
        expect(rows(d)).toEqual([]);
    });

    test('keeps the first report when the same user reports twice', () => {
        const d = db();
        const id = addListedSet(d, addUser(d, 'owner'));
        const reporter = addUser(d, 'r1');
        report(d, id, reporter, { reason: 'personal' });
        expect(report(d, id, reporter, { reason: 'other' })).toEqual({
            status: 'already_reported',
        });
        expect(rows(d).map((r) => r.reason)).toEqual(['personal']);
    });

    test('firstOpen is true only while the set has no open report', () => {
        const d = db();
        const id = addListedSet(d, addUser(d, 'owner'));
        const first = addUser(d, 'r1');
        expect(report(d, id, first)).toMatchObject({ firstOpen: true });
        expect(report(d, id, addUser(d, 'r2'))).toMatchObject({
            status: 'created',
            firstOpen: false,
        });
        deleteReports(d, id);
        expect(report(d, id, first)).toMatchObject({
            status: 'created',
            firstOpen: true,
        });
    });
});

describe('listReportedSets', () => {
    test('is empty without reports', () => {
        const d = db();
        addListedSet(d, addUser(d, 'owner'));
        expect(listReportedSets(d)).toEqual([]);
    });

    test('sums up a set’s reports, newest details first', () => {
        const d = db();
        const id = addListedSet(d, addUser(d, 'owner', 'own3r'), {
            title: '  Bones\n of the hand ',
        });
        report(d, id, addUser(d, 'r1'), { details: 'older' }, T0);
        report(d, id, addUser(d, 'r2'), {}, T1);
        report(
            d,
            id,
            addUser(d, 'r3'),
            { reason: 'copyright', details: 'newer' },
            T2
        );
        expect(listReportedSets(d)).toEqual([
            {
                studysetUUID: id,
                title: 'Bones of the hand',
                listed: true,
                shareToken: null,
                owner: {
                    id: 'owner',
                    name: 'owner',
                    username: 'own3r',
                    email: 'owner@example.com',
                    listedSets: 1,
                },
                reportCount: 3,
                reasons: [
                    { reason: 'spam', count: 2 },
                    { reason: 'copyright', count: 1 },
                ],
                details: [
                    {
                        reason: 'copyright',
                        text: 'newer',
                        createdAt: T2.toISOString(),
                    },
                    {
                        reason: 'spam',
                        text: 'older',
                        createdAt: T0.toISOString(),
                    },
                ],
                latestReportedAt: T2.toISOString(),
            },
        ]);
    });

    test('puts the most reported set first, then the longest waiting', () => {
        const d = db();
        const owner = addUser(d, 'owner');
        const [r1, r2] = [addUser(d, 'r1'), addUser(d, 'r2')];
        const newer = addListedSet(d, owner);
        const older = addListedSet(d, owner);
        const most = addListedSet(d, owner);
        report(d, newer, r1, {}, T1);
        report(d, older, r1, {}, T0);
        report(d, most, r1, {}, T2);
        report(d, most, r2, {}, T2);
        expect(listReportedSets(d).map((s) => s.studysetUUID)).toEqual([
            most,
            older,
            newer,
        ]);
    });

    test('leaves out a placeholder email and a missing username', () => {
        const d = db();
        const owner = addUser(d, 'owner');
        d.update(user)
            .set({ email: placeholderEmail(owner) })
            .where(eq(user.id, owner))
            .run();
        report(d, addListedSet(d, owner), addUser(d, 'r1'));
        expect(listReportedSets(d)[0]?.owner).toEqual({
            id: 'owner',
            name: 'owner',
            username: null,
            email: null,
            listedSets: 1,
        });
    });

    test('keeps a set its owner unpublished, as not listed', () => {
        const d = db();
        const owner = addUser(d, 'owner');
        const id = addListedSet(d, owner);
        report(d, id, addUser(d, 'r1'));
        unpublishStudyset(d, owner, id);
        expect(listReportedSets(d)).toMatchObject([
            { studysetUUID: id, listed: false, reportCount: 1 },
        ]);
    });

    test('names the link of a set shared by link, until it is hidden', () => {
        const d = db();
        const shareToken = 'ab'.repeat(16);
        const id = addListedSet(d, addUser(d, 'owner'), {
            isPublic: false,
            shareToken,
        });
        report(d, shareToken, addUser(d, 'r1'));
        expect(listReportedSets(d)).toMatchObject([
            {
                studysetUUID: id,
                listed: false,
                shareToken,
                owner: { listedSets: 1 },
            },
        ]);
        d.update(studyset).set({ hiddenAt: T1 }).run();
        expect(listReportedSets(d)).toMatchObject([
            { shareToken: null, owner: { listedSets: 0 } },
        ]);
    });

    test("counts each owner's listed sets", () => {
        const d = db();
        const [a, b] = [addUser(d, 'a'), addUser(d, 'b')];
        const r = addUser(d, 'r1');
        const two = addListedSet(d, a);
        addListedSet(d, a);
        addListedSet(d, a, { isPublic: false });
        const none = addListedSet(d, b);
        report(d, two, r, {}, T0);
        report(d, none, r, {}, T1);
        unpublishStudyset(d, b, none);
        expect(
            listReportedSets(d).map((s) => [s.owner.id, s.owner.listedSets])
        ).toEqual([
            ['a', 2],
            ['b', 0],
        ]);
    });

    test('never says who reported', () => {
        const d = db();
        const id = addListedSet(d, addUser(d, 'owner'));
        report(d, id, addUser(d, 'reporter-x', 'reporter_name'));
        expect(JSON.stringify(listReportedSets(d))).not.toContain('reporter');
    });
});

describe('deleteReports', () => {
    test('removes every report on one set and no other’s', () => {
        const d = db();
        const owner = addUser(d, 'owner');
        const [a, b] = [addListedSet(d, owner), addListedSet(d, owner)];
        const [r1, r2] = [addUser(d, 'r1'), addUser(d, 'r2')];
        report(d, a, r1);
        report(d, a, r2);
        report(d, b, r1);
        expect(deleteReports(d, a)).toBe(true);
        expect(rows(d).map((r) => r.studysetUUID)).toEqual([b]);
        expect(deleteReports(d, a)).toBe(false);
    });
});

test('reports go with the set or the reporter', () => {
    const d = db();
    const owner = addUser(d, 'owner');
    const [a, b] = [addListedSet(d, owner), addListedSet(d, owner)];
    const [r1, r2] = [addUser(d, 'r1'), addUser(d, 'r2')];
    report(d, a, r1);
    report(d, b, r1);
    report(d, b, r2);
    d.delete(studyset).where(eq(studyset.studysetUUID, a)).run();
    expect(rows(d).map((r) => r.studysetUUID)).toEqual([b, b]);
    d.delete(user).where(eq(user.id, r1)).run();
    expect(rows(d).map((r) => r.reporterId)).toEqual([r2]);
});
