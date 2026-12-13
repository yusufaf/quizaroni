import { describe, expect, test } from 'bun:test';
import {
    DEFAULT_ASSIGNMENT_SETTINGS,
    isValidAssignmentSettingsInput,
    meetsTarget,
    resolveAssignmentSettings,
} from '@quizaroni/shared-types';

describe('resolveAssignmentSettings', () => {
    test('no layers gives the unrestricted defaults', () => {
        expect(resolveAssignmentSettings()).toEqual(
            DEFAULT_ASSIGNMENT_SETTINGS
        );
    });

    test('later layers win field by field', () => {
        expect(
            resolveAssignmentSettings(
                { maxAttempts: 3, shuffle: true },
                { maxAttempts: 5 }
            )
        ).toEqual({
            ...DEFAULT_ASSIGNMENT_SETTINGS,
            maxAttempts: 5,
            shuffle: true,
        });
    });

    test('modes are deduped and kept in the canonical order', () => {
        expect(
            resolveAssignmentSettings({
                modes: ['type-write', 'flashcards', 'type-write'],
            }).modes
        ).toEqual(['flashcards', 'type-write']);
    });

    test('empty or unknown modes are skipped', () => {
        expect(resolveAssignmentSettings({ modes: [] }).modes).toEqual(
            DEFAULT_ASSIGNMENT_SETTINGS.modes
        );
        expect(
            resolveAssignmentSettings({ modes: ['flashcards', 'review'] }).modes
        ).toEqual(DEFAULT_ASSIGNMENT_SETTINGS.modes);
    });

    test('out-of-range or non-integer numbers are skipped', () => {
        const base = { maxAttempts: 2, timePerCard: 30, targetAccuracy: 50 };
        for (const bad of [
            { maxAttempts: 0 },
            { maxAttempts: 101 },
            { maxAttempts: 1.5 },
            { timePerCard: 9 },
            { timePerCard: 121 },
            { targetAccuracy: 0 },
            { targetAccuracy: 101 },
            { targetAccuracy: '80' },
        ]) {
            expect(resolveAssignmentSettings(base, bad)).toMatchObject(base);
        }
    });

    test('null clears the nullable fields', () => {
        expect(
            resolveAssignmentSettings(
                { maxAttempts: 2, timePerCard: 30, targetAccuracy: 50 },
                { maxAttempts: null, timePerCard: null, targetAccuracy: null }
            )
        ).toEqual(DEFAULT_ASSIGNMENT_SETTINGS);
    });

    test('unknown keys, bad booleans and non-object layers are skipped', () => {
        expect(
            resolveAssignmentSettings(null, 'x', [1], {
                extra: true,
                shuffle: 'yes',
                hideResults: 1,
            })
        ).toEqual(DEFAULT_ASSIGNMENT_SETTINGS);
    });

    test('never shares the defaults array', () => {
        const resolved = resolveAssignmentSettings();
        resolved.modes.pop();
        expect(DEFAULT_ASSIGNMENT_SETTINGS.modes).toHaveLength(4);
    });
});

describe('isValidAssignmentSettingsInput', () => {
    test('accepts a partial object of valid fields', () => {
        expect(isValidAssignmentSettingsInput({})).toBe(true);
        expect(
            isValidAssignmentSettingsInput({
                modes: ['matching'],
                shuffle: true,
                timePerCard: 10,
                maxAttempts: null,
                hideResults: false,
                targetAccuracy: 100,
            })
        ).toBe(true);
    });

    test('rejects any unknown key or invalid field', () => {
        for (const bad of [
            null,
            [],
            'x',
            { extra: 1 },
            { modes: [] },
            { modes: ['review'] },
            { timePerCard: 5 },
            { maxAttempts: 0 },
            { targetAccuracy: 101 },
            { shuffle: 'true' },
        ]) {
            expect(isValidAssignmentSettingsInput(bad)).toBe(false);
        }
    });
});

describe('meetsTarget', () => {
    test('needs both an accuracy and a target', () => {
        expect(meetsTarget(null, 80)).toBe(false);
        expect(meetsTarget(undefined, 80)).toBe(false);
        expect(meetsTarget(90, null)).toBe(false);
    });

    test('compares the rounded percentage', () => {
        expect(meetsTarget(79.4, 80)).toBe(false);
        expect(meetsTarget(79.5, 80)).toBe(true);
        expect(meetsTarget(100, 100)).toBe(true);
    });
});
