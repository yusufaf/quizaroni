// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import { getRememberedSettings, useStudySettingsStore } from './studySettings';

describe('study settings store', () => {
    beforeEach(() => {
        localStorage.clear();
        useStudySettingsStore.setState({ byMode: {} });
    });

    it('remembers settings per mode', () => {
        const saved = {
            ...DEFAULT_STUDY_SETTINGS,
            autoAdvance: false,
            answerWith: 'term' as const,
        };
        useStudySettingsStore.getState().remember('flashcards', saved);

        expect(getRememberedSettings('flashcards')).toEqual(saved);
        expect(getRememberedSettings('matching')).toEqual(
            DEFAULT_STUDY_SETTINGS
        );
    });

    it('keeps them in localStorage', () => {
        useStudySettingsStore.getState().remember('type-write', {
            ...DEFAULT_STUDY_SETTINGS,
            timedMode: true,
        });

        const stored = JSON.parse(localStorage.getItem('study-settings')!);
        expect(stored.state.byMode['type-write'].timedMode).toBe(true);
    });
});
