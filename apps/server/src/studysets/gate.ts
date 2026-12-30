import {
    hasLicenseConflict,
    isSubjectId,
    type PublishError,
    type SubjectId,
    type TextbookCredit,
} from '@quizaroni/shared-types';
import { and, eq, isNotNull, isNull, or } from 'drizzle-orm';
import { studyset } from '../db/schema';

export const MIN_PUBLISHABLE_CARDS = 4;

const filled = (value: unknown) =>
    typeof value === 'string' && value.trim() !== '';

// A card counts once both its term and definition hold text.
export function countCompleteCards(cards: readonly unknown[]): number {
    return cards.filter(
        (card) =>
            typeof card === 'object' &&
            card !== null &&
            !Array.isArray(card) &&
            filled((card as Record<string, unknown>).term) &&
            filled((card as Record<string, unknown>).definition)
    ).length;
}

export function cardsGateError(
    cards: readonly unknown[]
): Extract<PublishError, { code: 'notEnoughCards' }> | undefined {
    const actual = countCompleteCards(cards);
    return actual < MIN_PUBLISHABLE_CARDS
        ? { code: 'notEnoughCards', required: MIN_PUBLISHABLE_CARDS, actual }
        : undefined;
}

type Row = typeof studyset.$inferSelect;
export type Listable = Pick<Row, 'isPublic' | 'hiddenAt' | 'publishedAt'>;

// The one stored rule for what's on Explore: public, published and not
// hidden. Every path open to anyone uses this, LISTED or the share link rule
// below. While publishing is off
// (QZ_PUBLISH) the public paths list nothing on top of it; the moderation CLI
// and account deletion read the stored rule.
export function isListed(row: Listable): boolean {
    return row.isPublic && row.hiddenAt === null && row.publishedAt !== null;
}

export const LISTED = and(
    eq(studyset.isPublic, true),
    isNull(studyset.hiddenAt),
    isNotNull(studyset.publishedAt)
)!;

// Anyone with the share link may see the set. Separate from Explore: a set can
// be on both, and leaving Explore doesn't turn its link off.
export function isLinkShared(
    row: Pick<Row, 'shareToken' | 'hiddenAt'>
): boolean {
    return row.shareToken !== null && row.hiddenAt === null;
}

export const LINK_SHARED = and(
    isNotNull(studyset.shareToken),
    isNull(studyset.hiddenAt)
)!;

export const OPEN_TO_ANYONE = or(LISTED, LINK_SHARED)!;

// A hidden set is refused on that ground alone.
export function validatePublish(
    subject: unknown,
    row: {
        cards: readonly unknown[];
        hiddenAt: Date | null;
        credits: TextbookCredit[] | null;
    }
): { ok: true; subject: SubjectId } | { ok: false; errors: PublishError[] } {
    if (row.hiddenAt !== null) {
        return { ok: false, errors: [{ code: 'hidden' }] };
    }
    const errors: PublishError[] = [];
    if (!isSubjectId(subject)) errors.push({ code: 'invalidSubject' });
    const cardsError = cardsGateError(row.cards);
    if (cardsError) errors.push(cardsError);
    if (hasLicenseConflict(row.credits)) {
        errors.push({ code: 'licenseConflict' });
    }
    return errors.length === 0
        ? { ok: true, subject: subject as SubjectId }
        : { ok: false, errors };
}
