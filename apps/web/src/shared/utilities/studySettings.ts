import { z } from 'zod';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import type { StudySessionSettings } from 'shared/types';

export const StudySettingsSchema = z.object({
    shuffleCards: z.boolean(),
    timedMode: z.boolean(),
    timePerCard: z.number().min(10).max(120).optional(),
    audioEnabled: z.boolean(),
    autoAdvance: z.boolean(),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    hideImages: z.boolean(),
    answerWith: z.enum(['definition', 'term', 'mixed']),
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
