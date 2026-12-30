// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { cleanup, renderHook } from '@testing-library/react';
import {
    finishState,
    keepFinish,
    useFinishAfterSignIn,
} from './useFinishAfterSignIn';

const auth = vi.hoisted(() => ({ isAuthenticated: false }));
vi.mock('shared/auth/useAuth', () => ({ useAuth: () => auth }));

const finish = vi.fn();
const open = (path: string | null, isAuthenticated: boolean) => {
    auth.isAuthenticated = isAuthenticated;
    renderHook(() => useFinishAfterSignIn(path, finish)).unmount();
};

beforeEach(() => {
    sessionStorage.clear();
    finish.mockClear();
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

it('finishes once, on the page they left', () => {
    keepFinish(finishState('/a'));
    open('/b', true);
    open(null, true);
    expect(finish).not.toHaveBeenCalled();
    open('/a', true);
    open('/a', true);
    expect(finish).toHaveBeenCalledTimes(1);
});

it('does nothing for a page opened from a link', () => {
    open('/a', true);
    expect(finish).not.toHaveBeenCalled();
});

it('forgets it when they come back without signing in', () => {
    keepFinish(finishState('/a'));
    open('/a', false);
    open('/a', true);
    expect(finish).not.toHaveBeenCalled();
});

it('forgets it after an hour', () => {
    vi.useFakeTimers();
    keepFinish(finishState('/a'));
    vi.advanceTimersByTime(60 * 60_000);
    open('/a', true);
    expect(finish).not.toHaveBeenCalled();
});

it('ignores storage it cannot read', () => {
    sessionStorage.setItem('quizaroni.finishAfterSignIn', 'nonsense');
    open('/a', true);
    expect(finish).not.toHaveBeenCalled();
});

it.each([
    ['finishes nothing', { from: '/a' }],
    ['has no state', null],
])('forgets it at a later sign-in that %s', (_, state) => {
    keepFinish(finishState('/a'));
    keepFinish(state);
    open('/a', true);
    expect(finish).not.toHaveBeenCalled();
});
