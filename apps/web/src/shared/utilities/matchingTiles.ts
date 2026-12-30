import type { Card, CardSide } from 'shared/types';
import { imagesOn } from './cardFiles';

export type MatchTile = {
    id: string;
    /** The side of the card its text is from, for the text's language. */
    side?: CardSide;
    text: string;
    // Left column: what is asked; right column: what answers it (#426).
    column: 'prompt' | 'answer';
    // The card this tile counts for. Tiles with the same key can trade cards
    // when one is matched (#616), so don't derive it from the id.
    cardUUID: string;
    // Tiles with the same key are interchangeable.
    key: string;
    matched: boolean;
};

export type PairResult =
    | { kind: 'match'; cardUUID: string }
    // Right, but every card with this pair is already matched.
    | { kind: 'used' }
    | { kind: 'wrong' };

// The side's text plus its images, so cards that differ only by their images
// stay apart. Clips don't count: tiles don't play them, so two that look the
// same must be able to trade. Case counts: Co and CO are different answers.
export const tileKey = (card: Card, side: CardSide): string =>
    JSON.stringify([
        card[side].trim().normalize('NFC'),
        ...imagesOn(card.files, side)
            .map((file) => file.key)
            .sort(),
    ]);

export const checkPair = (
    prompt: MatchTile,
    answer: MatchTile,
    prompts: readonly MatchTile[],
    answers: readonly MatchTile[]
): PairResult => {
    const answerCards = new Set(
        answers.filter((t) => t.key === answer.key).map((t) => t.cardUUID)
    );
    // The clicked tile first, so its own card is preferred.
    const pairs = [prompt, ...prompts].filter(
        (t) => t.key === prompt.key && answerCards.has(t.cardUUID)
    );
    const open = pairs.find((t) => !t.matched);
    if (open) return { kind: 'match', cardUUID: open.cardUUID };
    return { kind: pairs.length > 0 ? 'used' : 'wrong' };
};

// Marks the tile matched for the card. If it was another card's tile, that
// card gets this card's own tile, which has the same key, so what is left on
// the board always pairs up.
export const claimTile = (
    tiles: readonly MatchTile[],
    tile: MatchTile,
    cardUUID: string
): MatchTile[] =>
    tiles.map((t) => {
        if (t.id === tile.id) return { ...t, cardUUID, matched: true };
        if (t.cardUUID === cardUUID) return { ...t, cardUUID: tile.cardUUID };
        return t;
    });
