import { z } from 'zod';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import type {
    AnswerWith,
    Card,
    CardSide,
    StudySessionSettings,
} from 'shared/types';

export const StudySettingsSchema = z.object({
    shuffleCards: z.boolean(),
    timedMode: z.boolean(),
    timePerCard: z.number().min(10).max(120).optional(),
    audioEnabled: z.boolean(),
    autoAdvance: z.boolean(),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    hideImages: z.boolean(),
    answerWith: z.enum(['definition', 'term', 'mixed']),
    newCardsPerSession: z.number().int().min(1).max(100),
});

type SettingsLayer = Partial<StudySessionSettings> | null | undefined;

/**
 * Builds a session's settings from layers, later layers winning field by
 * field: defaults, then what the student last chose in this mode. #280 adds
 * its layers here (instance defaults, then the assignment's own settings).
 * Every field is checked on its own, so an old or hand-edited stored layer
 * loses only its bad fields; unknown keys and undefined values are skipped
 * and never erase an earlier layer's value.
 */
export const resolveStudySettings = (
    ...layers: SettingsLayer[]
): StudySessionSettings => {
    const resolved: Record<string, unknown> = { ...DEFAULT_STUDY_SETTINGS };
    const shape = StudySettingsSchema.shape;
    for (const layer of layers) {
        if (!layer || typeof layer !== 'object') continue;
        for (const [key, value] of Object.entries(layer)) {
            if (value === undefined || !Object.hasOwn(shape, key)) continue;
            const field = shape[key as keyof typeof shape];
            if (field.safeParse(value).success) resolved[key] = value;
        }
    }
    return resolved as StudySessionSettings;
};

// FNV-1a, 32-bit, then murmur3's finalizer: a small stable hash, so Mixed
// gives a card the same side for the whole session without storing anything
// per card. FNV-1a alone multiplies by an odd prime, so its low bit is just
// the parity of the input; the finalizer mixes every bit into it.
const hash = (text: string): number => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
};

/**
 * The side the student answers with for this card (#426). Mixed picks per
 * card from the seed (the session ID), so a card keeps its side across
 * re-renders and resume, and Study again picks afresh.
 */
export const answerSideFor = (
    card: Card,
    answerWith: AnswerWith,
    seed: string
): CardSide => {
    if (answerWith !== 'mixed') return answerWith;
    return hash(`${seed}:${card.cardUUID}`) % 2 === 1 ? 'term' : 'definition';
};

export type CardSides = {
    prompt: string;
    answer: string;
    promptSide: CardSide;
    answerSide: CardSide;
};

// Reads the card; never changes it.
export const sidesFor = (card: Card, answerSide: CardSide): CardSides => {
    const promptSide: CardSide = answerSide === 'term' ? 'definition' : 'term';
    return {
        prompt: card[promptSide],
        answer: card[answerSide],
        promptSide,
        answerSide,
    };
};

export const getSides = (
    card: Card,
    answerWith: AnswerWith,
    seed: string
): CardSides => sidesFor(card, answerSideFor(card, answerWith, seed));
