import { describe, expect, it } from 'vite-plus/test';
import {
    type AssignmentStudySettings,
    DEFAULT_ASSIGNMENT_SETTINGS,
} from '@quizaroni/shared-types';
import {
    applyDraftEdit,
    changedSettings,
    draftToSettings,
    NO_EDITS,
    parseOptionalInt,
    settingsToDraft,
} from './assignmentSettingsDraft';

const FULL: AssignmentStudySettings = {
    modes: ['multiple-choice', 'matching'],
    shuffle: true,
    timePerCard: 45,
    maxAttempts: 3,
    hideResults: true,
    targetAccuracy: 80,
};

describe('parseOptionalInt', () => {
    it('reads empty as not set', () => {
        expect(parseOptionalInt('', 1, 10)).toBeNull();
        expect(parseOptionalInt('  ', 1, 10)).toBeNull();
    });

    it('accepts whole numbers in range', () => {
        expect(parseOptionalInt('1', 1, 10)).toBe(1);
        expect(parseOptionalInt(' 10 ', 1, 10)).toBe(10);
    });

    it('rejects anything else', () => {
        for (const text of ['0', '11', '2.5', '-1', 'abc', '1e1']) {
            expect(parseOptionalInt(text, 1, 10)).toBe('invalid');
        }
    });
});

describe('settingsToDraft and draftToSettings', () => {
    it('round-trip', () => {
        expect(draftToSettings(settingsToDraft(FULL))).toEqual(FULL);
        expect(
            draftToSettings(settingsToDraft(DEFAULT_ASSIGNMENT_SETTINGS))
        ).toEqual(DEFAULT_ASSIGNMENT_SETTINGS);
    });

    it('a timer that is off reads as no time limit and keeps a default', () => {
        const draft = settingsToDraft(DEFAULT_ASSIGNMENT_SETTINGS);
        expect(draft).toMatchObject({ timerOn: false, timePerCard: '30' });
        expect(
            draftToSettings({ ...draft, timePerCard: 'junk' })?.timePerCard
        ).toBeNull();
    });

    it('invalid text gives null', () => {
        const draft = settingsToDraft(FULL);
        expect(draftToSettings({ ...draft, maxAttempts: '0' })).toBeNull();
        expect(draftToSettings({ ...draft, targetAccuracy: '101' })).toBeNull();
        expect(draftToSettings({ ...draft, timePerCard: '5' })).toBeNull();
        expect(draftToSettings({ ...draft, timePerCard: '' })).toBeNull();
        expect(draftToSettings({ ...draft, modes: [] })).toBeNull();
    });
});

describe('applyDraftEdit and changedSettings', () => {
    const base = settingsToDraft(DEFAULT_ASSIGNMENT_SETTINGS);

    it('the timer switch and its seconds both mark timePerCard and copy both fields', () => {
        const on = applyDraftEdit(
            NO_EDITS,
            { ...base, timerOn: true },
            'timePerCard'
        );
        expect(on).toEqual({
            edits: { timerOn: true, timePerCard: '30' },
            dirty: ['timePerCard'],
        });
        const seconds = applyDraftEdit(
            on,
            { ...base, timerOn: true, timePerCard: '50' },
            'timePerCard'
        );
        expect(seconds.dirty).toEqual(['timePerCard']);
        expect(seconds.edits).toEqual({ timerOn: true, timePerCard: '50' });
    });

    it('sends only the dirty keys, or nothing', () => {
        expect(changedSettings(FULL, [])).toBeUndefined();
        expect(changedSettings(FULL, ['maxAttempts', 'modes'])).toEqual({
            maxAttempts: 3,
            modes: ['multiple-choice', 'matching'],
        });
    });
});
