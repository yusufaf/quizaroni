import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db';
import { userProfile } from '../db/schema';
import type { ParseResult } from '../users/metadata';
import { ensureProfile } from '../users/profile';
import { type Conn, ownedRow, ownedRows, type Row, writeOwned } from './store';
import {
    isStudysetUUID,
    MAX_BATCH_STUDYSETS,
    normalizeLabels,
} from './updates';

export const labelListSchema = z.array(z.string());

export const MAX_LABEL_LENGTH = 100;
export const MAX_PROFILE_LABELS = 500;

export function isLabel(value: unknown): value is string {
    return (
        typeof value === 'string' &&
        value === value.trim() &&
        value.length >= 1 &&
        value.length <= MAX_LABEL_LENGTH
    );
}

// The Manage Labels list lives on the profile; each set holds its own copy of
// the names it carries. Every operation keeps both in step in one transaction.
function profileLabels(tx: Conn, userId: string, now: Date): string[] {
    ensureProfile(tx, userId, now);
    return (
        tx
            .select({ labels: userProfile.labels })
            .from(userProfile)
            .where(eq(userProfile.userId, userId))
            .get()?.labels ?? []
    );
}

function writeProfileLabels(
    tx: Conn,
    userId: string,
    labels: string[],
    now: Date
): void {
    tx.update(userProfile)
        .set({ labels, updatedAt: now })
        .where(eq(userProfile.userId, userId))
        .run();
}

const sameList = (a: string[], b: string[]) =>
    a.length === b.length && a.every((label, i) => label === b[i]);

// A label-only set write; a set whose labels don't change is left alone.
function relabel(tx: Conn, row: Row, labels: string[], now: Date): void {
    if (sameList(row.labels, labels)) return;
    setLabels(tx, row, labels, now);
}

function setLabels(tx: Conn, row: Row, labels: string[], now: Date): void {
    const result = writeOwned(
        tx,
        row,
        { fields: { labels }, metadata: {} },
        now
    );
    // A write without cards can't be refused for its card files.
    if (result.status !== 'ok') throw new Error('label write refused');
}

const immediate = { behavior: 'immediate' } as const;

export function createLabel(
    db: Db,
    ownerId: string,
    label: string,
    target?: string,
    now = new Date()
): { status: 'ok' } | { status: 'not_found' } | { status: 'too_many' } {
    return db.transaction((tx) => {
        const row = target ? ownedRow(tx, ownerId, target) : undefined;
        if (target && !row) return { status: 'not_found' } as const;
        const stored = profileLabels(tx, ownerId, now);
        const labels = normalizeLabels(stored);
        if (!labels.includes(label)) {
            if (labels.length >= MAX_PROFILE_LABELS) {
                return { status: 'too_many' } as const;
            }
            labels.push(label);
        }
        if (!sameList(stored, labels)) {
            writeProfileLabels(tx, ownerId, labels, now);
        }
        if (row) {
            relabel(tx, row, normalizeLabels([...row.labels, label]), now);
        }
        return { status: 'ok' } as const;
    }, immediate);
}

// The old name finds the label; the client's list index is ignored, so a
// stale index can't rename the wrong one.
export function renameLabel(
    db: Db,
    ownerId: string,
    oldLabel: string,
    newLabel: string,
    now = new Date()
): { status: 'ok' } | { status: 'not_found' } | { status: 'exists' } {
    return db.transaction((tx) => {
        const labels = profileLabels(tx, ownerId, now);
        // Match trimmed names so labels saved before they were trimmed,
        // like "Bio ", are renamed too. The old name can be padded itself:
        // renaming "Bio " to "Bio" cleans up the stored copies.
        const oldName = oldLabel.trim();
        // With both "Bio" and "Bio " in the list, renaming "Bio " to a new
        // name must not take the clean label along.
        const exact =
            oldLabel !== oldName &&
            newLabel !== oldName &&
            labels.includes(oldName);
        const matches = (l: string) =>
            exact ? l === oldLabel : l.trim() === oldName;
        if (!labels.some(matches)) {
            return { status: 'not_found' } as const;
        }
        if (newLabel !== oldName && labels.some((l) => l.trim() === newLabel)) {
            return { status: 'exists' } as const;
        }
        const rename = (list: string[]) =>
            normalizeLabels(list.map((l) => (matches(l) ? newLabel : l)));
        const renamed = rename(labels);
        if (!sameList(labels, renamed)) {
            writeProfileLabels(tx, ownerId, renamed, now);
        }
        for (const row of ownedRows(tx, ownerId)) {
            if (row.labels.some(matches)) {
                relabel(tx, row, rename(row.labels), now);
            }
        }
        return { status: 'ok' } as const;
    }, immediate);
}

export function deleteLabels(
    db: Db,
    ownerId: string,
    toDelete: string[],
    now = new Date()
): void {
    const requested = new Set(toDelete);
    const names = new Set(toDelete.map((label) => label.trim()));
    db.transaction((tx) => {
        const labels = profileLabels(tx, ownerId, now);
        // Deleting only the padded one of "Bio" and "Bio " merges it into the
        // clean label, which the user did not ask to delete.
        const gone = new Set(
            [...names].filter(
                (name) => requested.has(name) || !labels.includes(name)
            )
        );
        const keep = (list: string[]) =>
            normalizeLabels(list.filter((l) => !gone.has(l.trim())));
        const kept = keep(labels);
        if (!sameList(labels, kept)) {
            writeProfileLabels(tx, ownerId, kept, now);
        }
        for (const row of ownedRows(tx, ownerId)) {
            if (row.labels.some((l) => names.has(l.trim()))) {
                relabel(tx, row, keep(row.labels), now);
            }
        }
    }, immediate);
}

// Partial, like the Lambda: ids the caller doesn't own are reported and the
// rest still update. Every assign writes, so updatedAt always moves, and each
// label is stored once. 'add' keeps the labels a set already has.
export function setStudysetLabels(
    db: Db,
    ownerId: string,
    updates: [string, string[]][],
    now = new Date(),
    mode: 'replace' | 'add' = 'replace'
): { updated: string[]; notFound: string[] } {
    return db.transaction((tx) => {
        const updated: string[] = [];
        const notFound: string[] = [];
        for (const [id, labels] of updates) {
            const row = ownedRow(tx, ownerId, id);
            if (!row) {
                notFound.push(id);
                continue;
            }
            const next = mode === 'add' ? [...row.labels, ...labels] : labels;
            setLabels(tx, row, normalizeLabels(next), now);
            updated.push(id);
        }
        return { updated, notFound };
    }, immediate);
}

export function parseLabelAssignments(
    value: unknown
): ParseResult<[string, string[]][]> {
    const invalid = {
        ok: false,
        status: 400,
        message: 'Invalid studysetUpdates',
    } as const;
    if (!Array.isArray(value)) return invalid;
    if (value.length > MAX_BATCH_STUDYSETS) {
        return { ok: false, status: 400, message: 'Too many study sets' };
    }
    const seen = new Set<string>();
    for (const item of value) {
        if (
            !Array.isArray(item) ||
            item.length !== 2 ||
            !isStudysetUUID(item[0]) ||
            !labelListSchema.safeParse(item[1]).success ||
            seen.has(item[0])
        ) {
            return invalid;
        }
        seen.add(item[0]);
    }
    return {
        ok: true,
        value: (value as [string, string[]][]).map(
            ([id, labels]): [string, string[]] => [id, normalizeLabels(labels)]
        ),
    };
}
