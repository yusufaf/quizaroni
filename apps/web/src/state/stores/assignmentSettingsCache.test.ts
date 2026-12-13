// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { DEFAULT_ASSIGNMENT_SETTINGS } from '@quizaroni/shared-types';
import {
    ASSIGNMENT_SETTINGS_CACHE_MAX,
    useAssignmentSettingsCache,
} from './assignmentSettingsCache';

const entry = (attempts: number) => ({
    settings: DEFAULT_ASSIGNMENT_SETTINGS,
    attemptsByViewer: attempts,
    attemptSessionIds: [],
});
const cache = () => useAssignmentSettingsCache.getState();

beforeEach(() => {
    vi.useRealTimers();
    useAssignmentSettingsCache.setState(
        useAssignmentSettingsCache.getInitialState(),
        true
    );
});

describe('assignment settings cache', () => {
    it('saves, reads and removes per account and assignment', () => {
        cache().save('u1', 'a1', entry(1));
        cache().save('u2', 'a1', entry(2));
        expect(cache().get('u1', 'a1')).toEqual(entry(1));
        expect(cache().get('u2', 'a1')).toEqual(entry(2));
        expect(cache().get('u1', 'a2')).toBeNull();
        cache().remove('u1', 'a1');
        expect(cache().get('u1', 'a1')).toBeNull();
        expect(cache().get('u2', 'a1')).toEqual(entry(2));
    });

    it('keeps the newest entries', () => {
        vi.useFakeTimers();
        for (let i = 0; i <= ASSIGNMENT_SETTINGS_CACHE_MAX; i++) {
            vi.setSystemTime(1_000 + i);
            cache().save('u1', `a${i}`, entry(i));
        }
        expect(Object.keys(cache().byKey)).toHaveLength(
            ASSIGNMENT_SETTINGS_CACHE_MAX
        );
        expect(cache().get('u1', 'a0')).toBeNull();
        expect(cache().get('u1', `a${ASSIGNMENT_SETTINGS_CACHE_MAX}`)).toEqual(
            entry(ASSIGNMENT_SETTINGS_CACHE_MAX)
        );
    });

    it('persists to localStorage', () => {
        cache().save('u1', 'a1', entry(1));
        expect(localStorage.getItem('assignment-settings')).toContain('u1:a1');
    });
});
