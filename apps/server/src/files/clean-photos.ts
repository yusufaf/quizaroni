import {
    type BigIntStats,
    chownSync,
    closeSync,
    existsSync,
    fchmodSync,
    fchownSync,
    fsyncSync,
    linkSync,
    lstatSync,
    mkdirSync,
    openSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { type ConfigDefaults, ConfigError, resolveDataDir } from '../config';
import {
    acquireDataDirLock,
    type DataDirLock,
    DataDirLockedError,
    LOCK_FILENAME,
} from '../data-dir-lock';
import { DB_FILENAME } from '../db';
import type { Output } from '../moderation/cli';
import { type Comparison, comparePictures } from './same-picture';
import { SNIFF_BYTES, sniffContentType } from './sniff';
import { FileStore } from './store';
import { isImageType, stripImageMetadata } from './strip-metadata';

export const CLEAN_PHOTOS_USAGE = `Usage:
  quizaroni clean-photos --dry-run [--data-dir <path>]
  quizaroni clean-photos --i-have-a-backup [--data-dir <path>]

Removes location, camera details and other hidden data from the card images and
profile pictures stored before version 0.13.0. Newer uploads are cleaned as they
arrive, so this is needed once. The images look the same afterwards; one that
can't be checked is left alone and listed.

Stop the server and back up the data directory first. You can stop the command
at any time and run it again: it carries on with the images that are left. It
needs up to about 400 MB of memory.

  --dry-run          Check every image and print the totals; change nothing.
                     Also works while the server runs
  --i-have-a-backup  Clean the images. The originals are only in your backup then
  --data-dir <path>  The data directory (QZ_DATA_DIR, same default as the server)`;

const CONSOLE: Output = {
    log: (line) => console.log(line),
    error: (line) => console.error(line),
};

const PROGRESS_EVERY = 100;

const REASONS: Record<Exclude<Comparison, 'same'>, string> = {
    different: 'the cleaned image would look different',
    unreadable: "the image can't be opened, so the result can't be checked",
};

type StoredFile = { key: string; path: string; stats: BigIntStats };

type Options = {
    defaults?: ConfigDefaults;
    out?: Output;
    /** For tests: how a cleaned image is checked. */
    compare?: typeof comparePictures;
    /** For tests: which files are names of the same file on disk. */
    groupOf?: (stats: BigIntStats) => string | undefined;
};

const hardLinkId = (stats: BigIntStats) =>
    stats.nlink > 1n ? `${stats.dev}:${stats.ino}` : undefined;

const isRoot = () => process.getuid?.() === 0;

/** Runs `quizaroni clean-photos`. Returns the exit code. */
export async function runCleanPhotos(
    argv: string[],
    env: Record<string, string | undefined>,
    cwd: string,
    o: Options = {}
): Promise<number> {
    const out = o.out ?? CONSOLE;
    const usageError = (message: string) => {
        out.error(message);
        out.error(CLEAN_PHOTOS_USAGE);
        return 1;
    };

    let values: {
        'dry-run'?: boolean;
        'i-have-a-backup'?: boolean;
        'data-dir'?: string;
        help?: boolean;
    };
    try {
        ({ values } = parseArgs({
            args: argv,
            strict: true,
            allowPositionals: false,
            options: {
                'dry-run': { type: 'boolean' },
                'i-have-a-backup': { type: 'boolean' },
                'data-dir': { type: 'string' },
                help: { type: 'boolean' },
            },
        }));
    } catch (err) {
        return usageError((err as Error).message);
    }
    if (values.help) {
        out.log(CLEAN_PHOTOS_USAGE);
        return 0;
    }
    const dryRun = values['dry-run'] === true;
    if (!dryRun && !values['i-have-a-backup']) {
        return usageError(
            'This changes stored images for good. Back up the data directory, then run it with --i-have-a-backup, or try --dry-run first.'
        );
    }

    let dataDir: string;
    try {
        dataDir = resolveDataDir(values['data-dir'], env, cwd, o.defaults);
    } catch (err) {
        if (!(err instanceof ConfigError)) throw err;
        return usageError(err.message);
    }
    // Checked before the lock, which would create a mistyped directory.
    if (!existsSync(join(dataDir, DB_FILENAME))) {
        out.error(
            `No Quizaroni database in ${dataDir}. Pass the server's data directory with --data-dir or QZ_DATA_DIR.`
        );
        return 1;
    }

    let lock: DataDirLock | undefined;
    if (!dryRun) {
        try {
            lock = lockDataDir(dataDir);
        } catch (err) {
            out.error(
                err instanceof DataDirLockedError
                    ? `Quizaroni is running on ${dataDir}; stop it first.`
                    : `Could not lock ${dataDir}: ${(err as Error).message}`
            );
            return 1;
        }
    }
    try {
        return await cleanStoredImages(dataDir, dryRun, out, o);
    } catch (err) {
        out.error(
            `Stopped early: ${(err as Error).message}. No image was damaged; you can run it again.`
        );
        return 1;
    } finally {
        lock?.release();
    }
}

/** Gives what root made in the data directory to the user the server runs as. */
function giveToServer(path: string, dataDir: string): void {
    if (!isRoot()) return;
    const { uid, gid } = statSync(join(dataDir, DB_FILENAME));
    chownSync(path, uid, gid);
}

function lockDataDir(dataDir: string): DataDirLock {
    const file = join(dataDir, LOCK_FILENAME);
    const existed = existsSync(file);
    const lock = acquireDataDirLock(dataDir);
    if (!existed) giveToServer(file, dataDir);
    return lock;
}

async function cleanStoredImages(
    dataDir: string,
    dryRun: boolean,
    out: Output,
    { compare = comparePictures, groupOf = hardLinkId }: Options
): Promise<number> {
    const files = new FileStore(dataDir);
    const replacer = new Replacer(files.stagingDir, dataDir);
    if (!dryRun) replacer.removeLeftover();

    let cleaned = 0;
    let alreadyClean = 0;
    let bytesRemoved = 0;
    const leftAlone: string[] = [];
    const leave = (file: { key: string }, reason: string) =>
        leftAlone.push(`${file.key}: ${reason}`);
    const failed = (file: { key: string }, err: unknown) => {
        // The server may delete a file during a dry run.
        const { code, message } = err as { code?: string; message: string };
        if (!(dryRun && code === 'ENOENT')) leave(file, message);
    };

    const clean = async (names: StoredFile[], bytes: Buffer) => {
        const type = sniffContentType(bytes.subarray(0, SNIFF_BYTES));
        if (!isImageType(type)) return;
        const cleanBytes = stripImageMetadata(bytes, type);
        if (cleanBytes.equals(bytes)) {
            alreadyClean += names.length;
            return;
        }
        const result = await compare(bytes, cleanBytes, type);
        if (result !== 'same') {
            for (const file of names) leave(file, REASONS[result]);
            return;
        }
        const before = cleaned;
        let source: string | undefined;
        for (const file of names) {
            try {
                if (!dryRun) {
                    if (!source || !replacer.link(source, file.path)) {
                        replacer.write(file, cleanBytes);
                    }
                    source ??= file.path;
                }
                cleaned++;
            } catch (err) {
                failed(file, err);
            }
        }
        if (cleaned > before) bytesRemoved += bytes.length - cleanBytes.length;
    };

    const groups = groupNames(files, groupOf, failed);
    let nextProgress = PROGRESS_EVERY;
    // Grows while it runs, when names turn out to be different files.
    for (const group of groups) {
        const { bytes, same, others } = readGroup(group, failed);
        if (others.length > 0) groups.push(others);
        if (!bytes) continue;
        try {
            await clean(same, bytes);
        } catch (err) {
            for (const file of same) failed(file, err);
        }
        const checked = cleaned + alreadyClean + leftAlone.length;
        if (checked >= nextProgress) {
            out.log(`${checked} images checked`);
            nextProgress = checked + PROGRESS_EVERY;
        }
    }

    out.log(
        dryRun
            ? `Dry run: nothing was changed. ${cleaned} images would be cleaned, which removes ${bytesRemoved} bytes. ${alreadyClean} are already clean.`
            : `Cleaned ${cleaned} images, which removed ${bytesRemoved} bytes. ${alreadyClean} were already clean.`
    );
    if (leftAlone.length > 0) {
        out.error(
            `${leftAlone.length} left alone, so they may still have hidden data:`
        );
        for (const line of leftAlone) out.error(`  ${line}`);
    }
    if (!dryRun) {
        out.log(
            'Your backups still have the original images. Delete the old ones once you are happy with the result.'
        );
    }
    return leftAlone.length > 0 ? 1 : 0;
}

/** Every stored file, with the names that share one file on disk together. */
function groupNames(
    files: FileStore,
    groupOf: (stats: BigIntStats) => string | undefined,
    failed: (file: { key: string }, err: unknown) => void
): StoredFile[][] {
    const groups: StoredFile[][] = [];
    const byId = new Map<string, StoredFile[]>();
    for (const key of files.listKeys()) {
        const path = files.pathOf(key)!;
        try {
            const stats = lstatSync(path, { bigint: true });
            if (!stats.isFile()) continue;
            const id = groupOf(stats);
            const known = id === undefined ? undefined : byId.get(id);
            if (known) {
                known.push({ key, path, stats });
                continue;
            }
            const group = [{ key, path, stats }];
            groups.push(group);
            if (id !== undefined) byId.set(id, group);
        } catch (err) {
            failed({ key }, err);
        }
    }
    return groups;
}

/**
 * Reads every name, and sets those with other bytes apart: a disk that reports
 * wrong inode numbers must never swap two people's photos.
 */
function readGroup(
    group: StoredFile[],
    failed: (file: StoredFile, err: unknown) => void
) {
    let bytes: Buffer | undefined;
    const same: StoredFile[] = [];
    const others: StoredFile[] = [];
    for (const file of group) {
        try {
            const read = readFileSync(file.path);
            bytes ??= read;
            (read.equals(bytes) ? same : others).push(file);
        } catch (err) {
            failed(file, err);
        }
    }
    return { bytes, same, others };
}

/**
 * Puts a finished file in place of a stored one with a rename, so stopping at
 * any point leaves the old file or the new one, never a part of either.
 */
class Replacer {
    // One name is enough: the lock allows one run at a time.
    private readonly temp: string;

    constructor(
        private readonly stagingDir: string,
        private readonly dataDir: string
    ) {
        this.temp = join(stagingDir, 'clean-photos');
    }

    removeLeftover(): void {
        rmSync(this.temp, { force: true });
    }

    write({ path, stats }: StoredFile, bytes: Uint8Array): void {
        this.makeStagingDir();
        this.removeLeftover();
        try {
            const fd = openSync(this.temp, 'wx', 0o600);
            try {
                writeFileSync(fd, bytes);
                fchmodSync(fd, Number(stats.mode) & 0o777);
                if (isRoot()) {
                    fchownSync(fd, Number(stats.uid), Number(stats.gid));
                }
                fsyncSync(fd);
            } finally {
                closeSync(fd);
            }
            renameSync(this.temp, path);
        } catch (err) {
            this.removeLeftover();
            throw err;
        }
    }

    /** Makes `path` another name of `source`. False if the disk can't. */
    link(source: string, path: string): boolean {
        this.removeLeftover();
        try {
            linkSync(source, this.temp);
            renameSync(this.temp, path);
            return true;
        } catch {
            return false;
        } finally {
            // A rename between two names of one file leaves both in place.
            this.removeLeftover();
        }
    }

    // The server has to be able to empty these when it starts.
    private makeStagingDir(): void {
        for (const dir of [dirname(this.stagingDir), this.stagingDir]) {
            if (existsSync(dir)) continue;
            mkdirSync(dir);
            giveToServer(dir, this.dataDir);
        }
    }
}
