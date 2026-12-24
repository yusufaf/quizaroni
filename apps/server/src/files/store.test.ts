import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OTHER_ID, SET_ID } from '../testing/studysets';
import { FileStore } from './store';

const PNG = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9,
]);
const FILE_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const KEY = `${SET_ID}/${FILE_ID}`;

let root: string;
let store: FileStore;
let warn: ReturnType<typeof spyOn>;

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'qz-files-'));
    store = new FileStore(root);
    warn = spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    warn.mockRestore();
    rmSync(root, { recursive: true, force: true });
});

function put(key: string, data: Uint8Array = PNG) {
    const temp = join(root, `tmp-${crypto.randomUUID()}`);
    writeFileSync(temp, data);
    store.place(temp, key);
}

describe('pathOf', () => {
    test('resolves card and avatar keys under the files dir', () => {
        expect(store.pathOf(KEY)).toBe(join(store.filesDir, SET_ID, FILE_ID));
        expect(store.pathOf(`avatars/u1/${FILE_ID}`)).toBe(
            join(store.filesDir, 'avatars', 'u1', FILE_ID)
        );
    });

    test('refuses traversal and malformed keys', () => {
        for (const key of [
            `${SET_ID}/..`,
            `../${SET_ID}/${FILE_ID}`,
            `${SET_ID}/../${OTHER_ID}`,
            `avatars/../${FILE_ID}`,
            'quizaroni.db',
            '',
        ]) {
            expect(store.pathOf(key)).toBeUndefined();
        }
    });
});

test('place then head gives the size and sniffed type', async () => {
    put(KEY);
    expect(await store.head(KEY)).toEqual({
        path: join(store.filesDir, SET_ID, FILE_ID),
        size: PNG.length,
        type: 'image/png',
    });
    expect(await store.head(`${SET_ID}/${OTHER_ID}`)).toBeUndefined();
    expect(await store.head('../x')).toBeUndefined();
});

describe('copyAll', () => {
    const TARGET = `${OTHER_ID}/${FILE_ID}`;

    test('copies so each key outlives the other', () => {
        put(KEY);
        store.copyAll([{ from: KEY, to: TARGET }]);
        store.remove(KEY);
        expect(readFileSync(store.pathOf(TARGET)!)).toEqual(Buffer.from(PNG));
    });

    test('skips a missing source or an invalid key without throwing', () => {
        expect(() =>
            store.copyAll([
                { from: KEY, to: TARGET },
                { from: 'avatars/u/' + FILE_ID, to: TARGET },
            ])
        ).not.toThrow();
        expect(existsSync(store.pathOf(TARGET)!)).toBe(false);
    });
});

test('sizes come from disk, and 0 for what is not there', () => {
    put(KEY);
    put(`${SET_ID}/${OTHER_ID}`, new Uint8Array(100));
    put(`${OTHER_ID}/${FILE_ID}`, new Uint8Array(5));
    expect(store.fileBytes(KEY)).toBe(PNG.length);
    expect(store.fileBytes(`${OTHER_ID}/${OTHER_ID}`)).toBe(0);
    expect(store.fileBytes('../x')).toBe(0);
    expect(store.studysetBytes(SET_ID)).toBe(PNG.length + 100);
    expect(store.studysetBytes(FILE_ID)).toBe(0);
    expect(store.studysetBytes('..')).toBe(0);
});

test('removeCardFiles removes only the named card files and never throws', () => {
    const avatar = `avatars/u1/${FILE_ID}`;
    const other = `${OTHER_ID}/${FILE_ID}`;
    for (const key of [KEY, other, avatar]) put(key);
    store.removeCardFiles([KEY, avatar, '../x', `${SET_ID}/${OTHER_ID}`]);
    expect(existsSync(store.pathOf(KEY)!)).toBe(false);
    expect(existsSync(store.pathOf(other)!)).toBe(true);
    expect(existsSync(store.pathOf(avatar)!)).toBe(true);
});

test('deleteStudysetFiles removes only the named sets', () => {
    put(KEY);
    put(`${OTHER_ID}/${FILE_ID}`);
    store.deleteStudysetFiles([SET_ID, '..', 'not-a-uuid']);
    expect(existsSync(join(store.filesDir, SET_ID))).toBe(false);
    expect(existsSync(store.pathOf(`${OTHER_ID}/${FILE_ID}`)!)).toBe(true);
});

test('pruneStudysetFiles keeps only the given files', () => {
    const gone = KEY.slice(0, -1) + '0';
    const other = `${OTHER_ID}/${FILE_ID}`;
    for (const key of [KEY, gone, other]) put(key);
    store.pruneStudysetFiles(SET_ID, new Set([KEY]));
    expect(existsSync(store.pathOf(KEY)!)).toBe(true);
    expect(existsSync(store.pathOf(gone)!)).toBe(false);
    expect(existsSync(store.pathOf(other)!)).toBe(true);
});

test('pruneStudysetFiles accepts a missing folder and ignores a bad id', () => {
    const error = spyOn(console, 'error').mockImplementation(() => {});
    put(KEY);
    store.pruneStudysetFiles(OTHER_ID, new Set());
    store.pruneStudysetFiles('..', new Set());
    expect(error).not.toHaveBeenCalled();
    expect(existsSync(store.pathOf(KEY)!)).toBe(true);
    error.mockRestore();
});

test('deleteAvatars removes only the named user avatar dir', () => {
    put(`avatars/u1/${FILE_ID}`);
    put(`avatars/u2/${FILE_ID}`);
    store.deleteAvatars('u1');
    expect(existsSync(join(store.filesDir, 'avatars', 'u1'))).toBe(false);
    expect(existsSync(store.pathOf(`avatars/u2/${FILE_ID}`)!)).toBe(true);
});

test('deleteAvatars ignores a user id that is not a path segment', () => {
    put(`avatars/u1/${FILE_ID}`);
    store.deleteAvatars('..');
    store.deleteAvatars('../u1');
    store.deleteAvatars('');
    expect(existsSync(store.pathOf(`avatars/u1/${FILE_ID}`)!)).toBe(true);
});

test('listAvatarKeys lists only well-formed avatar files', () => {
    expect(store.listAvatarKeys('u1')).toEqual([]);
    put(`avatars/u1/${FILE_ID}`);
    writeFileSync(join(store.filesDir, 'avatars', 'u1', 'junk'), 'x');
    expect(store.listAvatarKeys('u1')).toEqual([`avatars/u1/${FILE_ID}`]);
});

test('staging paths are checked and resetStaging empties the dir', () => {
    const upload = crypto.randomUUID();
    store.openStaging(upload);
    writeFileSync(store.stagingPath(upload, '1'), 'x');
    expect(() => store.stagingPath(upload, '../x')).toThrow();
    expect(() => store.stagingPath('../x', '1')).toThrow();
    store.resetStaging();
    expect(existsSync(store.stagingPath(upload, '1'))).toBe(false);
    expect(existsSync(store.stagingDir)).toBe(true);
});
