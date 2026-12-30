import { parseArgs } from 'node:util';
import {
    isShareToken,
    normalizeText,
    truncateText,
} from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { type ConfigDefaults, ConfigError, resolveDataDir } from '../config';
import {
    closeDatabase,
    DatabaseStateError,
    type Db,
    type Migration,
    openExistingDatabase,
} from '../db';
import { describeDbError } from '../db/errors';
import { studyset } from '../db/schema';
import { FEATURED_LIMIT } from '../public/explore';
import { isStudysetUUID } from '../studysets/updates';
import {
    featureSet,
    featuredCount,
    hideOwnerSets,
    hideSet,
    type ModerationResult,
    unfeatureSet,
    unhideSet,
    unpublishSet,
} from './moderation';

export const MODERATION_COMMANDS = ['feature', 'hide', 'unpublish'] as const;
export type ModerationCommand = (typeof MODERATION_COMMANDS)[number];

export function isModerationCommand(
    value: string | undefined
): value is ModerationCommand {
    return (MODERATION_COMMANDS as readonly (string | undefined)[]).includes(
        value
    );
}

export const MODERATION_USAGE = `Usage:
  quizaroni feature <set> [--clear] [--data-dir <path>]   Feature a listed set at the front of Explore's Featured row; --clear unfeatures it
  quizaroni hide <set> [--clear] [--data-dir <path>]      Take a set down: off Explore, its share link turned off, and its owner can't publish or share it again; --clear lifts that
  quizaroni hide <set> --owner [--data-dir <path>]        Take down every set of that set's owner that is on Explore or shared by link; undo each with hide --clear
  quizaroni unpublish <set> [--data-dir <path>]           Make a set private: off Explore, and its share link turned off; its owner can publish or share it again

  <set>                 A study set id, or its public or share link (https://<host>/view/...)
  --data-dir <path>     The server's data directory (QZ_DATA_DIR, same default as the server)

Runs safely while the server is running.`;

export type Output = { log(line: string): void; error(line: string): void };

const CONSOLE: Output = {
    log: (line) => console.log(line),
    error: (line) => console.error(line),
};

const isSetRef = (value: string) => isStudysetUUID(value) || isShareToken(value);

/** A set's id or its share link's token, given as it is or in a /view/ link. */
export function parseSetRef(value: string): string | undefined {
    const v = value.trim();
    if (isSetRef(v)) return v;
    try {
        const m = new URL(v).pathname.match(/^\/view\/([^/]+)\/?$/);
        if (!m?.[1]) return undefined;
        const ref = decodeURIComponent(m[1]);
        return isSetRef(ref) ? ref : undefined;
    } catch {
        return undefined;
    }
}

// Hidden or not: an operator can act on any set whose link they have.
function setIdOf(db: Db, ref: string): string | undefined {
    if (!isShareToken(ref)) return ref;
    return db
        .select({ id: studyset.studysetUUID })
        .from(studyset)
        .where(eq(studyset.shareToken, ref))
        .get()?.id;
}

// Set titles are user content; escape sequences in them must not reach the
// admin's terminal.
export function printable(text: string, maxChars = 60): string {
    const stripped = text
        .replace(/(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]/g, '')
        .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?/g, '')
        .replace(/[\p{Cc}\p{Cf}]/gu, ' ');
    return truncateText(normalizeText(stripped), maxChars);
}

type Operation = (db: Db, id: string, now: Date) => ModerationResult;

// [apply, undo with --clear]; unpublish has no undo because the owner republishes.
const OPERATIONS: Record<ModerationCommand, [Operation, Operation?]> = {
    feature: [featureSet, (db, id) => unfeatureSet(db, id)],
    hide: [hideSet, unhideSet],
    unpublish: [unpublishSet],
};

function messages(
    command: ModerationCommand,
    clear: boolean,
    id: string,
    t: string
): { changed: string; unchanged: string } {
    const set = `${id} "${t}"`;
    if (command === 'feature') {
        return clear
            ? { changed: `Unfeatured ${set}.`, unchanged: `${set} was not featured; nothing changed.` }
            : {
                  changed: `Featured ${set} at the front of Explore's Featured row.`,
                  unchanged: `${set} is already featured; nothing changed.`,
              };
    }
    if (command === 'hide') {
        return clear
            ? {
                  changed: `Unhid ${set}; its owner can publish or share it again. Copies made while it was hidden stay hidden.`,
                  unchanged: `${set} is not hidden; nothing changed.`,
              }
            : {
                  changed: `Hid ${set}: it is off Explore, its share link is off, and its owner can't publish or share it again. Undo with: quizaroni hide --clear ${id}`,
                  unchanged: `${set} is already hidden; nothing changed.`,
              };
    }
    return {
        changed: `Unpublished ${set}: it is off Explore and its share link is off. Its owner can publish or share it again (use hide to stop that).`,
        unchanged: `${set} is not published or shared by link. Any open reports on it were cleared.`,
    };
}

function hideByOwner(
    db: Db,
    id: string,
    now: Date
): { title: string; hidden: string[] } | undefined {
    const set = db
        .select({ ownerId: studyset.ownerId, title: studyset.title })
        .from(studyset)
        .where(eq(studyset.studysetUUID, id))
        .get();
    return (
        set && { title: set.title, hidden: hideOwnerSets(db, set.ownerId, now) }
    );
}

/** Runs one moderation command against the server's DB. Returns the exit code. */
export function runModeration(
    command: ModerationCommand,
    argv: string[],
    env: Record<string, string | undefined>,
    cwd: string,
    o: {
        defaults?: ConfigDefaults;
        migrations?: readonly Migration[];
        out?: Output;
        now?: Date;
    } = {}
): number {
    const out = o.out ?? CONSOLE;
    const usageError = (message: string) => {
        out.error(message);
        out.error(MODERATION_USAGE);
        return 1;
    };

    let values: {
        'data-dir'?: string;
        clear?: boolean;
        owner?: boolean;
        help?: boolean;
    };
    let positionals: string[];
    try {
        ({ values, positionals } = parseArgs({
            args: argv,
            strict: true,
            allowPositionals: true,
            options: {
                'data-dir': { type: 'string' },
                clear: { type: 'boolean' },
                owner: { type: 'boolean' },
                help: { type: 'boolean' },
            },
        }));
    } catch (err) {
        return usageError((err as Error).message);
    }
    if (values.help) {
        out.log(MODERATION_USAGE);
        return 0;
    }
    const clear = values.clear === true;
    const byOwner = values.owner === true;
    if (byOwner && (command !== 'hide' || clear)) {
        return usageError(
            '--owner works only with hide, and without --clear; undo it one set at a time'
        );
    }
    const [apply, undo] = OPERATIONS[command];
    const operation = clear ? undo : apply;
    if (!operation) {
        return usageError(
            `${command} has no --clear; the owner can publish the set again`
        );
    }
    if (positionals.length !== 1) {
        return usageError(`${command} takes exactly one study set id or link`);
    }
    const given = positionals[0] ?? '';
    const ref = parseSetRef(given);
    if (ref === undefined) {
        return usageError(
            `Not a study set id or /view/ link: "${printable(given)}"`
        );
    }

    const flag = values['data-dir'];
    let dataDir: string;
    try {
        dataDir = resolveDataDir(flag, env, cwd, o.defaults);
    } catch (err) {
        if (!(err instanceof ConfigError)) throw err;
        return usageError(err.message);
    }

    let opened: ReturnType<typeof openExistingDatabase>;
    try {
        opened = openExistingDatabase(dataDir, o.migrations);
    } catch (err) {
        out.error(
            err instanceof DatabaseStateError
                ? err.message
                : `Could not open the database in ${dataDir}: ${describeDbError(err)}`
        );
        return 1;
    }

    try {
        const now = o.now ?? new Date();
        const id = setIdOf(opened.db, ref);
        if (id === undefined) {
            out.error(`No study set with the share link ${ref} in ${dataDir}.`);
            return 1;
        }
        if (byOwner) {
            const result = hideByOwner(opened.db, id, now);
            if (!result) {
                out.error(`No study set ${id} in ${dataDir}.`);
                return 1;
            }
            const { hidden } = result;
            const set = `${id} "${printable(result.title)}"`;
            if (hidden.length === 0) {
                out.log(
                    `The owner of ${set} has no public sets; nothing changed.`
                );
                return 0;
            }
            const sets = hidden.length === 1 ? 'set' : 'sets';
            out.log(
                `Hid ${hidden.length} public ${sets} by the owner of ${set}. Undo each with: quizaroni hide --clear <id>`
            );
            for (const hiddenId of hidden) out.log(hiddenId);
            return 0;
        }
        const result = operation(opened.db, id, now);
        if (result.status === 'not_found') {
            out.error(`No study set ${id} in ${dataDir}.`);
            return 1;
        }
        const t = printable(result.row.title);
        if (result.status === 'not_listed') {
            out.error(
                `Study set ${id} "${t}" is not on Explore (private, unpublished or hidden); only a listed set can be featured.`
            );
            return 1;
        }
        const text = messages(command, clear, id, t);
        out.log(result.status === 'changed' ? text.changed : text.unchanged);
        if (command === 'feature' && !clear) {
            const n = featuredCount(opened.db);
            if (n > FEATURED_LIMIT) {
                out.log(
                    `${n} sets are featured; Explore shows the newest ${FEATURED_LIMIT}.`
                );
            }
        }
        return 0;
    } catch (err) {
        out.error(`Could not ${command} ${ref}: ${describeDbError(err)}`);
        return 1;
    } finally {
        closeDatabase(opened.sqlite);
    }
}
