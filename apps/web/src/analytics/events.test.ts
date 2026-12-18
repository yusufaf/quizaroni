// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { trackEvent } from './events';
import { UMAMI_BEFORE_SEND } from './redact';

function addTrackerTag(): HTMLScriptElement {
    const tag = document.createElement('script');
    tag.setAttribute('data-before-send', UMAMI_BEFORE_SEND);
    tag.src = '/q/s.js';
    document.head.append(tag);
    return tag;
}

afterEach(() => {
    // An error settles any queue a test left waiting, so no state leaks.
    for (const tag of document.querySelectorAll('script[data-before-send]')) {
        tag.dispatchEvent(new Event('error'));
        tag.remove();
    }
    vi.unstubAllGlobals();
});

describe('trackEvent', () => {
    test('does nothing when analytics is off', () => {
        expect(() => trackEvent('signup', { method: 'email' })).not.toThrow();
        expect('umami' in window).toBe(false);
    });

    test('sends the event and its data to the tracker', () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        trackEvent('set-created', { source: 'blank' });
        expect(track).toHaveBeenCalledTimes(1);
        expect(track).toHaveBeenCalledWith('set-created', { source: 'blank' });
    });

    test('never throws when the tracker does', () => {
        vi.stubGlobal('umami', {
            track: () => {
                throw new Error('tracker broke');
            },
        });
        expect(() => trackEvent('signup', { method: 'email' })).not.toThrow();
    });

    test('swallows a rejected send', async () => {
        vi.stubGlobal('umami', {
            track: () => Promise.reject(new Error('hook broke')),
        });
        trackEvent('signup', { method: 'email' });
        // Vitest fails the run on an unhandled rejection.
        await new Promise((resolve) => setTimeout(resolve));
    });

    test('waits for a tracker tag that is still loading', () => {
        const tag = addTrackerTag();
        trackEvent('signup', { method: 'email' });
        trackEvent('set-created', { source: 'blank' });

        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        expect(track).not.toHaveBeenCalled();

        tag.dispatchEvent(new Event('load'));
        expect(track.mock.calls).toEqual([
            ['signup', { method: 'email' }],
            ['set-created', { source: 'blank' }],
        ]);

        tag.dispatchEvent(new Event('load'));
        expect(track).toHaveBeenCalledTimes(2);
    });

    test('drops queued events when the tracker fails to load', () => {
        const tag = addTrackerTag();
        trackEvent('signup', { method: 'email' });
        tag.dispatchEvent(new Event('error'));

        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        tag.dispatchEvent(new Event('load'));
        expect(track).not.toHaveBeenCalled();

        trackEvent('study-started', { mode: 'matching' });
        expect(track).toHaveBeenCalledWith('study-started', {
            mode: 'matching',
        });
    });

    test('event data is typed: a title is not allowed', () => {
        vi.stubGlobal('umami', { track: vi.fn() });
        // @ts-expect-error a title is not event data
        trackEvent('set-created', { source: 'blank', title: 'x' });
        // @ts-expect-error a UUID is not event data
        trackEvent('study-started', { mode: 'review', studysetUUID: 'x' });
    });
});
