// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { consumeSignupMarker, newAccountPath } from './signupMarker';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    history.replaceState(null, '', '/');
});

const here = () => location.pathname + location.search + location.hash;

describe('newAccountPath', () => {
    test('adds the provider to the return path', () => {
        expect(newAccountPath('/', 'google')).toBe('/?signup=google');
    });

    test('keeps the query and hash', () => {
        expect(newAccountPath('/explore?q=a#x', 'github')).toBe(
            '/explore?q=a&signup=github#x'
        );
    });
});

describe('consumeSignupMarker', () => {
    test('strips the marker and sends the signup event', () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        history.replaceState(null, '', '/explore?q=a&signup=github#x');
        consumeSignupMarker();
        expect(here()).toBe('/explore?q=a#x');
        expect(track).toHaveBeenCalledTimes(1);
        expect(track).toHaveBeenCalledWith('signup', {
            method: 'github',
            source: 'other',
        });
    });

    test('says when sign-up began on a public set', () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        history.replaceState(null, '', '/view/some-id?signup=google');
        consumeSignupMarker();
        expect(track).toHaveBeenCalledWith('signup', {
            method: 'google',
            source: 'public-set',
        });
    });

    test('strips an unknown provider without an event', () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        history.replaceState(null, '', '/?signup=evil');
        consumeSignupMarker();
        expect(here()).toBe('/');
        expect(track).not.toHaveBeenCalled();
    });

    test('leaves an address without the marker alone', () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        history.replaceState(null, '', '/explore?q=a');
        const replace = vi.spyOn(history, 'replaceState');
        consumeSignupMarker();
        expect(replace).not.toHaveBeenCalled();
        expect(track).not.toHaveBeenCalled();
    });
});
