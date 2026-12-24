import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AccountLimitCode } from '@quizaroni/shared-types';
import type { Db } from '../db';
import { FileStore } from '../files/store';
import { addUser, openTestDb, OTHER_ID, SET_ID } from '../testing/studysets';
import {
    AccountLimitError,
    type AccountLimits,
    AccountQuota,
    NO_LIMITS,
} from './quota';
import { createStudyset } from './store';

const FILE_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const KEY = `${SET_ID}/${FILE_ID}`;
const COPY = { from: KEY, to: `${OTHER_ID}/${FILE_ID}` };

let root: string;
let files: FileStore;
let db: Db;
let closeDb: () => void;

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'qz-quota-'));
    files = new FileStore(root);
    ({ db, close: closeDb } = openTestDb());
    addUser(db, 'ada');
    addUser(db, 'bob');
    createStudyset(db, 'ada', { studysetUUID: SET_ID });
    put(KEY, 60);
});

afterEach(() => {
    closeDb();
    rmSync(root, { recursive: true, force: true });
});

function put(key: string, bytes: number) {
    const temp = join(root, 'temp');
    writeFileSync(temp, new Uint8Array(bytes));
    files.place(temp, key);
}

const quota = (limits: Partial<AccountLimits>) =>
    new AccountQuota(files, { ...NO_LIMITS, ...limits });

function codeOf(run: () => void): AccountLimitCode | undefined {
    try {
        run();
    } catch (err) {
        if (err instanceof AccountLimitError) return err.code;
        throw err;
    }
    return undefined;
}

describe('assertSets', () => {
    test('allows the last set and refuses the next', () => {
        const q = quota({ maxSets: 3 });
        expect(codeOf(() => q.assertSets(db, 'ada', 2))).toBeUndefined();
        expect(codeOf(() => q.assertSets(db, 'ada', 3))).toBe('SET_LIMIT');
    });

    test("ignores another user's sets, and 0 is no limit", () => {
        const q = quota({ maxSets: 1 });
        expect(codeOf(() => q.assertSets(db, 'bob', 1))).toBeUndefined();
        expect(
            codeOf(() => quota({}).assertSets(db, 'ada', 5000))
        ).toBeUndefined();
    });
});

describe('assertStorage', () => {
    test('allows exactly the quota and refuses one byte more', () => {
        const q = quota({ storageBytes: 100 });
        expect(codeOf(() => q.assertStorage(db, 'ada', 40))).toBeUndefined();
        expect(codeOf(() => q.assertStorage(db, 'ada', 41))).toBe(
            'STORAGE_QUOTA'
        );
    });

    test('adds up every set of the user, and only theirs', () => {
        createStudyset(db, 'ada', { studysetUUID: OTHER_ID });
        put(`${OTHER_ID}/${FILE_ID}`, 30);
        const q = quota({ storageBytes: 100 });
        expect(codeOf(() => q.assertStorage(db, 'ada', 10))).toBeUndefined();
        expect(codeOf(() => q.assertStorage(db, 'ada', 11))).toBe(
            'STORAGE_QUOTA'
        );
        expect(codeOf(() => q.assertStorage(db, 'bob', 100))).toBeUndefined();
    });

    test('adding nothing passes when already over, and 0 is no limit', () => {
        const q = quota({ storageBytes: 10 });
        expect(codeOf(() => q.assertStorage(db, 'ada', 0))).toBeUndefined();
        expect(codeOf(() => q.assertStorage(db, 'ada', -5))).toBeUndefined();
        expect(
            codeOf(() => quota({}).assertStorage(db, 'ada', 1e12))
        ).toBeUndefined();
    });
});

test('assertCopies counts each source file at its full size', () => {
    const q = quota({ storageBytes: 120 });
    expect(codeOf(() => q.assertCopies(db, 'ada', []))).toBeUndefined();
    expect(codeOf(() => q.assertCopies(db, 'ada', [COPY]))).toBeUndefined();
    expect(codeOf(() => q.assertCopies(db, 'ada', [COPY, COPY]))).toBe(
        'STORAGE_QUOTA'
    );
});
