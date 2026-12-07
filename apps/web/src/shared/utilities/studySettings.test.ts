import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import type { Card } from 'shared/types';
import { answerSideFor, getSides, resolveStudySettings } from './studySettings';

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
            resolveStudySettings(
                { timePerCard: 30 },
                { timePerCard: undefined }
            ).timePerCard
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

describe('newCardsPerSession (#428)', () => {
    it('defaults to 20', () => {
        expect(resolveStudySettings().newCardsPerSession).toBe(20);
    });

    it('keeps a stored limit in range', () => {
        expect(
            resolveStudySettings({ newCardsPerSession: 35 }).newCardsPerSession
        ).toBe(35);
    });

    it.each([0, 101, 2.5])('drops a stored limit of %s', (limit) => {
        expect(
            resolveStudySettings({ newCardsPerSession: limit })
                .newCardsPerSession
        ).toBe(20);
    });
});

describe('getSides (#426)', () => {
    const card = (cardUUID: string): Card => ({
        cardUUID,
        term: `${cardUUID} term`,
        definition: `${cardUUID} def`,
        categories: [],
        files: [],
        important: false,
        notes: [],
    });

    it('answers with the definition by default and the term when asked', () => {
        expect(getSides(card('c1'), 'definition', 's')).toEqual({
            prompt: 'c1 term',
            answer: 'c1 def',
            promptSide: 'term',
            answerSide: 'definition',
        });
        expect(getSides(card('c1'), 'term', 's')).toEqual({
            prompt: 'c1 def',
            answer: 'c1 term',
            promptSide: 'definition',
            answerSide: 'term',
        });
    });

    it('mixed is stable per seed and card, and uses both sides', () => {
        const cards = Array.from({ length: 8 }, (_, i) => card(`c${i}`));
        const sides = cards.map((c) => answerSideFor(c, 'mixed', 'session-1'));
        expect(
            cards.map((c) => answerSideFor(c, 'mixed', 'session-1'))
        ).toEqual(sides);
        expect(new Set(sides)).toEqual(new Set(['term', 'definition']));
    });

    it('mixed picks afresh per session, not just inverted', () => {
        const cards = Array.from({ length: 12 }, (_, i) => card(`c${i}`));
        const pattern = (seed: string) =>
            cards.map((c) => answerSideFor(c, 'mixed', seed)).join();
        const flip = (p: string) =>
            p.replace(/term|definition/g, (s) =>
                s === 'term' ? 'definition' : 'term'
            );
        const base = pattern('session-0');
        const others = Array.from({ length: 10 }, (_, i) =>
            pattern(`session-${i + 1}`)
        );
        expect(others.some((p) => p !== base && p !== flip(base))).toBe(true);
    });

    it('never changes the card', () => {
        const frozen = Object.freeze(card('c1'));
        expect(() => getSides(frozen, 'mixed', 's')).not.toThrow();
        expect(frozen).toEqual(card('c1'));
    });
});
