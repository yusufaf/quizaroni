import type { PastaShapeName } from 'shared/components/PastaShape/drawings';
import type { StudyMode } from 'shared/types';

/** Each study mode's locale key and pasta shape. */
export const STUDY_MODE_TILES = {
    flashcards: { key: 'flashcards', shape: 'ravioli' },
    'multiple-choice': { key: 'multipleChoice', shape: 'rigatoni' },
    matching: { key: 'matching', shape: 'farfalle' },
    'type-write': { key: 'typeWrite', shape: 'penne' },
    review: { key: 'review', shape: 'fusilli' },
} as const satisfies Record<StudyMode, { key: string; shape: PastaShapeName }>;
