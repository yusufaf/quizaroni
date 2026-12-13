import {
    ASSIGNMENT_MAX_ATTEMPTS_LIMIT,
    ASSIGNMENT_TARGET_ACCURACY_MAX,
    ASSIGNMENT_TARGET_ACCURACY_MIN,
    ASSIGNMENT_TIME_PER_CARD_MAX,
    ASSIGNMENT_TIME_PER_CARD_MIN,
    type AssignableStudyMode,
    type AssignmentStudySettings,
} from '@quizaroni/shared-types';

// The form's copy of the settings: number fields keep the text as typed, so
// half-typed or out-of-range input can be shown and block submitting.
export type AssignmentSettingsDraft = {
    modes: AssignableStudyMode[];
    shuffle: boolean;
    timerOn: boolean;
    timePerCard: string;
    maxAttempts: string;
    hideResults: boolean;
    targetAccuracy: string;
};

export type SettingKey = keyof AssignmentStudySettings;

export const DEFAULT_TIMER_SECONDS = 30;

export const RANGES = {
    timePerCard: [ASSIGNMENT_TIME_PER_CARD_MIN, ASSIGNMENT_TIME_PER_CARD_MAX],
    maxAttempts: [1, ASSIGNMENT_MAX_ATTEMPTS_LIMIT],
    targetAccuracy: [
        ASSIGNMENT_TARGET_ACCURACY_MIN,
        ASSIGNMENT_TARGET_ACCURACY_MAX,
    ],
} as const;

// Empty is "not set"; anything else must be a whole number in range.
export const parseOptionalInt = (
    text: string,
    min: number,
    max: number
): number | null | 'invalid' => {
    const trimmed = text.trim();
    if (trimmed === '') return null;
    if (!/^\d+$/.test(trimmed)) return 'invalid';
    const value = Number(trimmed);
    return value >= min && value <= max ? value : 'invalid';
};

export const settingsToDraft = (
    s: AssignmentStudySettings
): AssignmentSettingsDraft => ({
    modes: [...s.modes],
    shuffle: s.shuffle,
    timerOn: s.timePerCard !== null,
    timePerCard: String(s.timePerCard ?? DEFAULT_TIMER_SECONDS),
    maxAttempts: s.maxAttempts === null ? '' : String(s.maxAttempts),
    hideResults: s.hideResults,
    targetAccuracy: s.targetAccuracy === null ? '' : String(s.targetAccuracy),
});

// Null while any field is invalid. A timer that's on needs its seconds.
export const draftToSettings = (
    d: AssignmentSettingsDraft
): AssignmentStudySettings | null => {
    const time = d.timerOn
        ? parseOptionalInt(d.timePerCard, ...RANGES.timePerCard)
        : null;
    const maxAttempts = parseOptionalInt(d.maxAttempts, ...RANGES.maxAttempts);
    const targetAccuracy = parseOptionalInt(
        d.targetAccuracy,
        ...RANGES.targetAccuracy
    );
    if (
        time === 'invalid' ||
        (d.timerOn && time === null) ||
        maxAttempts === 'invalid' ||
        targetAccuracy === 'invalid' ||
        d.modes.length === 0
    ) {
        return null;
    }
    return {
        modes: [...d.modes],
        shuffle: d.shuffle,
        timePerCard: time,
        maxAttempts,
        hideResults: d.hideResults,
        targetAccuracy,
    };
};

const draftFieldsFor = (key: SettingKey): (keyof AssignmentSettingsDraft)[] =>
    key === 'timePerCard' ? ['timerOn', 'timePerCard'] : [key];

export type DraftEdits = {
    edits: Partial<AssignmentSettingsDraft>;
    dirty: SettingKey[];
};

export const NO_EDITS: DraftEdits = { edits: {}, dirty: [] };

// Records one change: the setting becomes dirty and the draft fields behind
// it are copied, so the shown draft is the defaults with these on top.
export const applyDraftEdit = (
    { edits, dirty }: DraftEdits,
    next: AssignmentSettingsDraft,
    changed: SettingKey
): DraftEdits => {
    const copied: Partial<AssignmentSettingsDraft> = { ...edits };
    for (const field of draftFieldsFor(changed)) {
        (copied as Record<string, unknown>)[field] = next[field];
    }
    return {
        edits: copied,
        dirty: dirty.includes(changed) ? dirty : [...dirty, changed],
    };
};

// Only the settings the teacher changed; undefined when none, so the server
// applies its own defaults to the rest.
export const changedSettings = (
    settings: AssignmentStudySettings,
    dirty: SettingKey[]
): Partial<AssignmentStudySettings> | undefined => {
    if (dirty.length === 0) return undefined;
    const out: Partial<AssignmentStudySettings> = {};
    for (const key of dirty) {
        (out as Record<string, unknown>)[key] = settings[key];
    }
    return out;
};
