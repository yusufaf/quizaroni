import type { TFunction } from 'i18next';
import {
    ASSIGNABLE_STUDY_MODES,
    type AssignableStudyMode,
    type AssignmentStudySettings,
} from '@quizaroni/shared-types';

const MODE_LABEL_KEYS = {
    flashcards: 'modes.flashcards.title',
    'multiple-choice': 'modes.multipleChoice.title',
    matching: 'modes.matching.title',
    'type-write': 'modes.typeWrite.title',
} as const satisfies Record<AssignableStudyMode, string>;

export const modeLabel = (
    mode: AssignableStudyMode,
    t: TFunction<'study'>
): string => t(MODE_LABEL_KEYS[mode]);

// One short label per setting that limits students, for chips and the
// dialog's summary line. Empty when nothing is restricted.
export function assignmentSettingsChips(
    settings: AssignmentStudySettings,
    t: TFunction<'common'>,
    tStudy: TFunction<'study'>
): string[] {
    const chips: string[] = [];
    if (settings.modes.length < ASSIGNABLE_STUDY_MODES.length) {
        chips.push(
            settings.modes.map((mode) => modeLabel(mode, tStudy)).join(', ')
        );
    }
    if (settings.shuffle) {
        chips.push(t('classes.assignments.settings.summary.shuffled'));
    }
    if (settings.timePerCard !== null) {
        chips.push(
            t('classes.assignments.settings.summary.timer', {
                seconds: settings.timePerCard,
            })
        );
    }
    if (settings.maxAttempts !== null) {
        chips.push(
            t('classes.assignments.settings.summary.attempts', {
                count: settings.maxAttempts,
            })
        );
    }
    if (settings.hideResults) {
        chips.push(t('classes.assignments.settings.summary.hidden'));
    }
    if (settings.targetAccuracy !== null) {
        chips.push(
            t('classes.assignments.settings.summary.target', {
                target: settings.targetAccuracy,
            })
        );
    }
    return chips;
}
