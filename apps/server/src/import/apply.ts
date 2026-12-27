import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Db } from '../db';
import { account, studyset, user, userProfile } from '../db/schema';
import { SNIFF_BYTES, sniffContentType } from '../files/sniff';
import type { FileStore } from '../files/store';
import { isImageType, stripImageMetadata } from '../files/strip-metadata';
import { isPlainObject } from '../users/metadata';
import type { ImportPlan } from './plan';

/**
 * Copies the planned files (when `files` is given), without the metadata in
 * images, and inserts every row in one transaction. A dry run passes no
 * FileStore and an in-memory DB.
 */
export function applyImport(
    db: Db,
    files: FileStore | undefined,
    plan: ImportPlan
): void {
    const targets = new Set<string>();
    for (const copy of plan.copies) {
        if (targets.has(copy.to)) {
            throw new Error(`Two files would be copied to ${copy.to}`);
        }
        targets.add(copy.to);
    }

    const placed: string[] = [];
    const cleanedSizes = new Map<string, number>();
    try {
        if (files) {
            for (const copy of plan.copies) {
                const to = files.pathOf(copy.to);
                if (!to) throw new Error(`Unsafe file key ${copy.to}`);
                mkdirSync(dirname(to), { recursive: true });
                let data = readFileSync(copy.from);
                const type = sniffContentType(data.subarray(0, SNIFF_BYTES));
                if (isImageType(type)) {
                    data = stripImageMetadata(data, type);
                    cleanedSizes.set(copy.to, data.length);
                }
                writeFileSync(to, data, { flag: 'wx' });
                placed.push(to);
            }
        }
        db.transaction(
            (tx) => {
                for (const u of plan.users) {
                    tx.insert(user).values(u.user).run();
                    tx.insert(userProfile).values(u.profile).run();
                    for (const a of u.accounts)
                        tx.insert(account).values(a).run();
                }
                for (const s of plan.studysets)
                    tx.insert(studyset)
                        .values({
                            ...s,
                            cards: withCleanedSizes(s.cards, cleanedSizes),
                        })
                        .run();
            },
            { behavior: 'immediate' }
        );
    } catch (err) {
        for (const path of placed) rmSync(path, { force: true });
        throw err;
    }
}

/** The cards with the stored size on each file whose metadata was removed. */
function withCleanedSizes(
    cards: ImportPlan['studysets'][number]['cards'],
    sizes: ReadonlyMap<string, number>
) {
    return cards?.map((card) =>
        Array.isArray(card.files)
            ? {
                  ...card,
                  files: card.files.map((file: unknown) => {
                      if (!isPlainObject(file)) return file;
                      const size = sizes.get(String(file.key));
                      return size === undefined ? file : { ...file, size };
                  }),
              }
            : card
    );
}
