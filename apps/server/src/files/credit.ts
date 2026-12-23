import { type ImageCredit, readImageCredit } from '@quizaroni/shared-types';
import { isPlainObject, type JsonObject } from '../users/metadata';

/** For views that rebuild a file field by field: adds nothing when absent. */
export function creditOf(file: JsonObject): { credit?: ImageCredit } {
    const credit = readImageCredit(file.credit);
    return credit ? { credit } : {};
}

/** The file with a credit that is safe to show, or with none. */
export function withReadCredit(
    file: JsonObject,
    stored?: ImageCredit
): JsonObject {
    if (!stored && !Object.hasOwn(file, 'credit')) return file;
    // Always the last key, so cards that are the same also compare the same.
    const { credit: _credit, ...rest } = file;
    return { ...rest, ...(stored ? { credit: stored } : creditOf(file)) };
}

/** Every stored credit, by file key. */
export function creditsByKey(cards: JsonObject[]): Map<string, ImageCredit> {
    const credits = new Map<string, ImageCredit>();
    for (const card of cards) {
        if (!isPlainObject(card) || !Array.isArray(card.files)) continue;
        for (const file of card.files) {
            if (!isPlainObject(file) || typeof file.key !== 'string') continue;
            const { credit } = creditOf(file);
            if (credit) credits.set(file.key, credit);
        }
    }
    return credits;
}

/**
 * Cards from a client, with credits it can be trusted on. A stored credit
 * always wins: an app cached from before credits drops them on save, and an
 * image whose licence asks for credit must never lose it.
 */
export function restoreCredits(
    cards: JsonObject[],
    stored: Map<string, ImageCredit>
): JsonObject[] {
    return cards.map((card) => {
        if (!isPlainObject(card) || !Array.isArray(card.files)) return card;
        return {
            ...card,
            files: card.files.map((file: unknown) =>
                isPlainObject(file)
                    ? withReadCredit(file, stored.get(file.key as string))
                    : file
            ),
        };
    });
}
