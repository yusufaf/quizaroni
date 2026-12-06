import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import { resolveStudySettings } from './studySettings';

describe('resolveStudySettings', () => {
    it('returns the defaults with no layers', () => {
        expect(resolveStudySettings()).toEqual(DEFAULT_STUDY_SETTINGS);
        expect(resolveStudySettings(null, undefined)).toEqual(
            DEFAULT_STUDY_SETTINGS
        );
    });

    it('lets a later layer win field by field', () => {
        const resolved = resolveStudySettings(
            { shuffleCards: true, difficulty: 'hard' },
            { difficulty: 'easy', answerWith: 'term' }
        );
        expect(resolved).toEqual({
            ...DEFAULT_STUDY_SETTINGS,
            shuffleCards: true,
            difficulty: 'easy',
            answerWith: 'term',
        });
    });

    it('drops unknown keys and invalid values without throwing', () => {
        const resolved = resolveStudySettings({
            bogus: 1,
            difficulty: 'extreme',
            timePerCard: 'x',
            autoAdvance: false,
        } as never);
        expect(resolved).toEqual({
            ...DEFAULT_STUDY_SETTINGS,
            autoAdvance: false,
        });
        expect(resolved).not.toHaveProperty('bogus');
    });

    it('never lets undefined erase an earlier value', () => {
        expect(
            resolveStudySettings({ timePerCard: 30 }, { timePerCard: undefined })
                .timePerCard
        ).toBe(30);
    });

    it('fills answerWith for settings stored before it existed', () => {
        const stored = {
            shuffleCards: true,
            timedMode: false,
            audioEnabled: false,
            autoAdvance: true,
            difficulty: 'medium',
            hideImages: false,
        } as const;
        expect(resolveStudySettings(stored).answerWith).toBe('definition');
    });
});
