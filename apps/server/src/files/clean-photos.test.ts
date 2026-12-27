import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import {
    chmodSync,
    chownSync,
    existsSync,
    linkSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { LOCK_FILENAME } from '../data-dir-lock';
import { DB_FILENAME } from '../db';
import { WAV_BYTES } from '../testing/files';
import { holdDataDirLock } from '../testing/hold-lock';
import {
    cornersPng,
    hugePng,
    latin1,
    photoJpeg,
    plainGif,
    pngChunk,
    pngWith,
    PRIVATE,
    secret,
    taggedGif,
    taggedPng,
} from '../testing/images';
import { CLEAN_PHOTOS_USAGE, runCleanPhotos } from './clean-photos';
import { comparePictures } from './same-picture';
import { sniffContentType } from './sniff';
import { type ImageType, stripImageMetadata } from './strip-metadata';

type RunOptions = NonNullable<Parameters<typeof runCleanPhotos>[3]>;

const SET = '11111111-1111-4111-8111-111111111111';
const COPY = '22222222-2222-4222-8222-222222222222';
/** Keys sort by `n`, so it also sets the order files are handled in. */
const cardKey = (n: number, set = SET) =>
    `${set}/${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const AVATAR = `avatars/user1/${cardKey(1).split('/')[1]}`;

let dataDir: string;

beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'qz-clean-'));
    writeFileSync(join(dataDir, DB_FILENAME), '');
});

afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
});

const pathOf = (key: string) => join(dataDir, 'files', ...key.split('/'));
const tempFile = () => join(dataDir, 'tmp', 'uploads', 'clean-photos');
const read = (key: string) => readFileSync(pathOf(key));

function store(key: string, bytes: Uint8Array): void {
    mkdirSync(dirname(pathOf(key)), { recursive: true });
    writeFileSync(pathOf(key), bytes);
}

function link(from: string, to: string): void {
    mkdirSync(dirname(pathOf(to)), { recursive: true });
    linkSync(pathOf(from), pathOf(to));
}

const fileId = (key: string) => {
    const { dev, ino } = statSync(pathOf(key), { bigint: true });
    return `${dev}:${ino}`;
};

const cleanVersion = (bytes: Buffer) =>
    stripImageMetadata(bytes, sniffContentType(bytes) as ImageType);

/** A tagged PNG that differs from every other `n`. */
const numberedPng = (n: number) =>
    pngWith(
        pngChunk('gAMA', Buffer.from([0, 0, 0xb1, n])),
        pngChunk('tEXt', latin1(`Author\0${PRIVATE}`))
    );

/** Everything in the data directory: contents and modified times. */
function snapshot() {
    const names = readdirSync(dataDir, { recursive: true }) as string[];
    return names.sort().map((name) => {
        const path = join(dataDir, name);
        const stats = statSync(path);
        return stats.isFile()
            ? [name, stats.mtimeMs, Bun.hash(readFileSync(path))]
            : [name];
    });
}

async function run(args: string[], o: RunOptions = {}) {
    const lines: string[] = [];
    const add = (line: string) => void lines.push(line);
    const code = await runCleanPhotos(
        [...args, '--data-dir', dataDir],
        {},
        dataDir,
        { out: { log: add, error: add }, ...o }
    );
    return { code, output: lines.join('\n') };
}

const clean = (o?: RunOptions) => run(['--i-have-a-backup'], o);
const dryRun = (o?: RunOptions) => run(['--dry-run'], o);

test('cleans every stored image once and leaves other files alone', async () => {
    const photo = await photoJpeg();
    const text = latin1(`${PRIVATE} notes`);
    store(cardKey(1), photo);
    store(cardKey(2), taggedPng());
    store(cardKey(3), taggedGif());
    store(cardKey(4), cornersPng());
    store(cardKey(5), WAV_BYTES);
    store(cardKey(6), text);
    store(AVATAR, photo);
    store('not-a-key', photo);

    const before = snapshot();
    const preview = await dryRun();
    expect(preview.code).toBe(0);
    expect(preview.output).toContain('4 images would be cleaned');
    expect(preview.output).toContain('1 are already clean');
    expect(snapshot()).toEqual(before);

    const first = await clean();
    expect(first.code).toBe(0);
    expect(first.output).toContain('Cleaned 4 images');
    expect(first.output).toContain('1 were already clean');
    expect(first.output).toContain('backups still have');
    expect(read(cardKey(1))).toEqual(cleanVersion(photo));
    expect(read(cardKey(2))).toEqual(cleanVersion(taggedPng()));
    expect(read(cardKey(3))).toEqual(plainGif());
    expect(read(AVATAR)).toEqual(cleanVersion(photo));
    for (const key of [cardKey(1), cardKey(2), cardKey(3), AVATAR]) {
        expect(read(key).includes(secret)).toBe(false);
    }
    expect(read(cardKey(5))).toEqual(Buffer.from(WAV_BYTES));
    expect(read(cardKey(6))).toEqual(text);
    expect(read('not-a-key')).toEqual(photo);
    expect(existsSync(tempFile())).toBe(false);

    const files = snapshot();
    const again = await clean();
    expect(again.code).toBe(0);
    expect(again.output).toContain('Cleaned 0 images');
    expect(again.output).toContain('5 were already clean');
    expect(snapshot()).toEqual(files);
});

describe('changes nothing', () => {
    test('without a backup', async () => {
        store(cardKey(1), taggedPng());
        const before = snapshot();
        const { code, output } = await run([]);
        expect(code).toBe(1);
        expect(output).toContain('--i-have-a-backup');
        expect(snapshot()).toEqual(before);
    });

    test('while the server runs, but a dry run works', async () => {
        store(cardKey(1), taggedPng());
        const holder = await holdDataDirLock(dataDir);
        try {
            const { code, output } = await clean();
            expect(code).toBe(1);
            expect(output).toContain('stop it first');
            expect(read(cardKey(1))).toEqual(taggedPng());
            const preview = await dryRun();
            expect(preview.code).toBe(0);
            expect(preview.output).toContain('1 images would be cleaned');
            expect(read(cardKey(1))).toEqual(taggedPng());
        } finally {
            await holder.stop();
        }
    });

    test('in a folder without a database', async () => {
        const real = dataDir;
        dataDir = join(real, 'typo');
        try {
            const { code, output } = await clean();
            expect(code).toBe(1);
            expect(output).toContain('No Quizaroni database');
            expect(existsSync(dataDir)).toBe(false);
        } finally {
            dataDir = real;
        }
    });
});

test('--help prints the usage', async () => {
    expect(await run(['--help'])).toEqual({
        code: 0,
        output: CLEAN_PHOTOS_USAGE,
    });
});

describe('copies that share a file on disk', () => {
    test('are cleaned and still share it', async () => {
        const photo = await photoJpeg();
        const keys = [cardKey(1), cardKey(2), cardKey(1, COPY)];
        store(keys[0]!, photo);
        for (const key of keys.slice(1)) link(keys[0]!, key);

        expect((await dryRun()).output).toContain('3 images would be cleaned');
        const { code, output } = await clean();
        expect(code).toBe(0);
        expect(output).toContain('Cleaned 3 images');
        for (const key of keys) {
            expect(read(key)).toEqual(cleanVersion(photo));
        }
        expect(new Set(keys.map(fileId)).size).toBe(1);
        expect(existsSync(tempFile())).toBe(false);
    });

    test('are all cleaned after a run that stopped between them', async () => {
        const photo = await photoJpeg();
        store(cardKey(1), cleanVersion(photo));
        store(cardKey(2), photo);
        link(cardKey(2), cardKey(3));
        expect((await clean()).code).toBe(0);
        for (const n of [1, 2, 3]) {
            expect(read(cardKey(n))).toEqual(cleanVersion(photo));
        }
    });

    test.each([
        ['a clean photo', [1, 2, 3, 4]],
        ['a text file', [4, 1, 2, 3]],
    ])(
        'are never mixed up when the disk reports wrong ids, %s first',
        async (_name, order) => {
            const [first, text, a, b] = order.map((n) => cardKey(n));
            store(first!, cornersPng());
            store(text!, latin1('just text'));
            store(a!, numberedPng(1));
            store(b!, numberedPng(2));
            const groupOf = () => 'all the same';

            const preview = await dryRun({ groupOf });
            expect(preview.output).toContain('2 images would be cleaned');
            const { code, output } = await clean({ groupOf });
            expect(code).toBe(0);
            expect(output).toContain('Cleaned 2 images');
            expect(output).toContain('1 were already clean');
            expect(read(first!)).toEqual(cornersPng());
            expect(read(text!)).toEqual(latin1('just text'));
            expect(read(a!)).toEqual(cleanVersion(numberedPng(1)));
            expect(read(b!)).toEqual(cleanVersion(numberedPng(2)));
        }
    );
});

describe('an image that cannot be checked', () => {
    test('is left alone and reported, and the rest are cleaned', async () => {
        const broken = Buffer.concat([
            taggedPng().subarray(0, 33),
            pngChunk('tEXt', latin1(`Author\0${PRIVATE}`)),
        ]);
        store(cardKey(1), broken);
        store(cardKey(2), numberedPng(2));
        store(cardKey(3), numberedPng(3));
        const { code, output } = await clean({
            compare: async (before, after, type) =>
                before.equals(numberedPng(2))
                    ? 'different'
                    : comparePictures(before, after, type),
        });
        expect(code).toBe(1);
        expect(output).toContain('Cleaned 1 images');
        expect(output).toContain('2 left alone');
        expect(output).toContain(`${cardKey(1)}: the image can't be opened`);
        expect(output).toContain(`${cardKey(2)}: the cleaned image would`);
        expect(read(cardKey(1))).toEqual(broken);
        expect(read(cardKey(2))).toEqual(numberedPng(2));
        expect(read(cardKey(3))).toEqual(cleanVersion(numberedPng(3)));
    });

    test('does not include a huge one', async () => {
        store(cardKey(1), hugePng());
        store(cardKey(2), numberedPng(2));
        const { code, output } = await clean();
        expect(code).toBe(0);
        expect(output).toContain('Cleaned 2 images');
        expect(read(cardKey(1)).includes(secret)).toBe(false);
    });
});

describe('a file the server deletes during a dry run', () => {
    test('before it is read', async () => {
        for (const n of [1, 2, 3]) store(cardKey(n), numberedPng(n));
        let calls = 0;
        const { code, output } = await dryRun({
            groupOf: () => {
                // The first file is listed but not read, the second neither.
                if (calls++ === 0) {
                    rmSync(pathOf(cardKey(1)));
                    rmSync(pathOf(cardKey(2)));
                }
                return undefined;
            },
        });
        expect(code).toBe(0);
        expect(output).toContain('1 images would be cleaned');
    });

    test('while another is compared', async () => {
        for (const n of [1, 2, 3]) store(cardKey(n), numberedPng(n));
        const { code, output } = await dryRun({
            compare: async () => {
                rmSync(pathOf(cardKey(2)), { force: true });
                return 'same';
            },
        });
        expect(code).toBe(0);
        expect(output).toContain('2 images would be cleaned');
    });
});

test('a half-written file from an earlier run is removed', async () => {
    store(cardKey(1), numberedPng(1));
    mkdirSync(dirname(tempFile()), { recursive: true });
    writeFileSync(tempFile(), numberedPng(1).subarray(0, 20));
    expect((await clean()).code).toBe(0);
    expect(read(cardKey(1))).toEqual(cleanVersion(numberedPng(1)));
    expect(existsSync(tempFile())).toBe(false);
});

test.skipIf(process.platform === 'win32')('keeps the file mode', async () => {
    store(cardKey(1), numberedPng(1));
    chmodSync(pathOf(cardKey(1)), 0o640);
    expect((await clean()).code).toBe(0);
    expect(statSync(pathOf(cardKey(1))).mode & 0o777).toBe(0o640);
});

test.skipIf(process.getuid?.() !== 0)(
    'what root makes belongs to the user the server runs as',
    async () => {
        store(cardKey(1), numberedPng(1));
        chownSync(join(dataDir, DB_FILENAME), 1234, 1234);
        chownSync(pathOf(cardKey(1)), 1234, 1234);
        expect((await clean()).code).toBe(0);
        for (const path of [
            join(dataDir, LOCK_FILENAME),
            join(dataDir, 'tmp'),
            join(dataDir, 'tmp', 'uploads'),
            pathOf(cardKey(1)),
        ]) {
            expect([path, statSync(path).uid]).toEqual([path, 1234]);
        }
    }
);

/** Over a megabyte, and different every time. */
function noisePng(): Buffer {
    const side = 600;
    const rows = randomBytes((side * 3 + 1) * side);
    for (let y = 0; y < side; y++) rows[y * (side * 3 + 1)] = 0;
    const header = Buffer.from('00000000000000000802000000', 'hex');
    header.writeUInt32BE(side, 0);
    header.writeUInt32BE(side, 4);
    return Buffer.concat([
        cornersPng().subarray(0, 8),
        pngChunk('IHDR', header),
        pngChunk('tEXt', latin1(`Author\0${PRIVATE}`)),
        pngChunk('IDAT', deflateSync(rows, { level: 1 })),
        pngChunk('IEND', new Uint8Array()),
    ]);
}

test('a run killed midway leaves whole files, and the next one finishes', async () => {
    const originals = new Map<string, Buffer>();
    for (let n = 0; n < 40; n++) {
        const png = noisePng();
        originals.set(cardKey(n), png);
        store(cardKey(n), png);
    }
    const changedFiles = () =>
        [...originals].filter(
            ([key, png]) => statSync(pathOf(key)).size !== png.length
        ).length;

    const child = Bun.spawn(
        [
            process.execPath,
            resolve(import.meta.dir, '../index.ts'),
            'clean-photos',
            '--i-have-a-backup',
            '--data-dir',
            dataDir,
        ],
        { stdout: 'ignore', stderr: 'ignore' }
    );
    while (changedFiles() === 0 && child.exitCode === null) await Bun.sleep(1);
    child.kill('SIGKILL');
    await child.exited;

    let done = 0;
    for (const [key, png] of originals) {
        const now = read(key);
        if (now.equals(cleanVersion(png))) done++;
        else expect(now.equals(png)).toBe(true);
    }
    if (done === 0 || done === originals.size) {
        throw new Error(`The kill came at the wrong time: ${done} were cleaned`);
    }

    const { code, output } = await clean();
    expect(code).toBe(0);
    expect(output).toContain(`Cleaned ${originals.size - done} images`);
    for (const [key, png] of originals) {
        expect(read(key).equals(cleanVersion(png))).toBe(true);
    }
}, 60_000);
