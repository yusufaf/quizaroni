import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import {
    addListedSet,
    addUser,
    bookCredit,
    openTestDb,
    OTHER_ID,
    PHRASEBOOK_CREDIT,
    rowOf,
    SET_ID,
    T0,
} from '../testing/studysets';
import {
    openedBy,
    sharedRow,
    shareStudyset,
    unshareStudyset,
} from './share-link';
import { createStudyset, getStudyset, unlistedView, viewBytes } from './store';

let current: ReturnType<typeof openTestDb>;
let db: Db;
let a: string;

beforeEach(() => {
    current = openTestDb();
    db = current.db;
    a = addUser(db, 'a');
    createStudyset(db, a, { studysetUUID: SET_ID }, T0);
});
afterEach(() => current.close());

function share(id = SET_ID): string {
    const result = shareStudyset(db, a, id);
    if (result.status !== 'ok') throw new Error(result.status);
    return result.studyset.shareToken!;
}

const change = (fields: Partial<typeof studyset.$inferInsert>) =>
    db.update(studyset).set(fields).where(eq(studyset.studysetUUID, SET_ID)).run();

describe('shareStudyset', () => {
    test('makes a link for a set with no cards and no subject', () => {
        const before = rowOf(db, SET_ID)!;
        const token = share();
        expect(token).toMatch(/^[0-9a-f]{32}$/);
        // Not an edit: only the token changes.
        expect(rowOf(db, SET_ID)).toEqual({ ...before, shareToken: token });
        expect(getStudyset(db, a, SET_ID)?.shareToken).toBe(token);
    });

    test('a repeat keeps the link that is already out', () => {
        expect(share()).toBe(share());
    });

    test('turning it off kills the link, and a new one is different', () => {
        const before = rowOf(db, SET_ID)!;
        const old = share();
        expect(unshareStudyset(db, a, SET_ID)).toMatchObject({ status: 'ok' });
        expect(rowOf(db, SET_ID)).toEqual(before);
        expect(getStudyset(db, a, SET_ID)).not.toHaveProperty('shareToken');
        expect(sharedRow(db, old)).toBeUndefined();
        const next = share();
        expect(next).not.toBe(old);
        expect(sharedRow(db, old)).toBeUndefined();
        expect(sharedRow(db, next)?.studysetUUID).toBe(SET_ID);
    });

    test('a hidden set is refused, but its link can be turned off', () => {
        share();
        change({ hiddenAt: T0 });
        expect(shareStudyset(db, a, SET_ID)).toEqual({
            status: 'refused',
            errors: [{ code: 'hidden' }],
        });
        expect(getStudyset(db, a, SET_ID)).not.toHaveProperty('shareToken');
        expect(unshareStudyset(db, a, SET_ID).status).toBe('ok');
        expect(rowOf(db, SET_ID)?.shareToken).toBeNull();
    });

    test('licenses that conflict are refused', () => {
        change({ credits: [PHRASEBOOK_CREDIT, bookCredit('a')] });
        expect(shareStudyset(db, a, SET_ID)).toEqual({
            status: 'refused',
            errors: [{ code: 'licenseConflict' }],
        });
        expect(rowOf(db, SET_ID)?.shareToken).toBeNull();
    });

    test("another account's set and a missing one are not found", () => {
        const b = addUser(db, 'b');
        const token = share();
        for (const [owner, id] of [[b, SET_ID], [a, OTHER_ID]] as const) {
            expect(shareStudyset(db, owner, id)).toEqual({ status: 'not_found' });
            expect(unshareStudyset(db, owner, id)).toEqual({
                status: 'not_found',
            });
        }
        expect(rowOf(db, SET_ID)?.shareToken).toBe(token);
    });
});

describe('sharedRow', () => {
    test('the id opens only a set on Explore, the token only a shared one', () => {
        const token = share();
        expect(sharedRow(db, SET_ID)).toBeUndefined();
        expect(sharedRow(db, token)?.studysetUUID).toBe(SET_ID);

        const listed = addListedSet(db, a);
        expect(sharedRow(db, listed)?.studysetUUID).toBe(listed);
        const both = share(listed);
        expect(sharedRow(db, listed)?.studysetUUID).toBe(listed);
        expect(sharedRow(db, both)?.studysetUUID).toBe(listed);
    });

    test('a hidden set opens for nobody while its token is stored', () => {
        const token = share();
        change({ hiddenAt: T0 });
        expect(rowOf(db, SET_ID)?.shareToken).toBe(token);
        expect(sharedRow(db, token)).toBeUndefined();
    });

    test.each([undefined, null, '', 7, 'abc', 'A'.repeat(32), '0'.repeat(33)])(
        '%p opens nothing',
        (ref) => {
            expect(openedBy(ref)).toBeUndefined();
            expect(sharedRow(db, ref)).toBeUndefined();
        }
    );
});

test('the token is left out of the size cap and of a set while publishing is off', () => {
    const before = viewBytes(rowOf(db, SET_ID)!);
    share();
    expect(viewBytes(rowOf(db, SET_ID)!)).toBe(before);
    expect(unlistedView(getStudyset(db, a, SET_ID)!)).not.toHaveProperty(
        'shareToken'
    );
});
