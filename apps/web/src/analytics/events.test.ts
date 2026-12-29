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

/** The page is still loading, as it is when the deferred tracker hasn't run. */
const pageLoading = () =>
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');

afterEach(() => {
    // An error settles any queue a test left waiting, so no state leaks.
    for (const tag of document.querySelectorAll('script[data-before-send]')) {
        tag.dispatchEvent(new Event('error'));
        tag.remove();
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('trackEvent', () => {
    test('does nothing when analytics is off', () => {
        expect(() =>
            trackEvent('signup', { method: 'email', source: 'other' })
        ).not.toThrow();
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
        expect(() =>
            trackEvent('signup', { method: 'email', source: 'other' })
        ).not.toThrow();
    });

    test('swallows a rejected send', async () => {
        vi.stubGlobal('umami', {
            track: () => Promise.reject(new Error('hook broke')),
        });
        trackEvent('signup', { method: 'email', source: 'other' });
        // Vitest fails the run on an unhandled rejection.
        await new Promise((resolve) => setTimeout(resolve));
    });

    test('waits for a tracker tag that is still loading', () => {
        pageLoading();
        const tag = addTrackerTag();
        trackEvent('signup', { method: 'email', source: 'other' });
        trackEvent('set-created', { source: 'blank' });

        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        expect(track).not.toHaveBeenCalled();

        tag.dispatchEvent(new Event('load'));
        expect(track.mock.calls).toEqual([
            ['signup', { method: 'email', source: 'other' }],
            ['set-created', { source: 'blank' }],
        ]);

        tag.dispatchEvent(new Event('load'));
        expect(track).toHaveBeenCalledTimes(2);
    });

    test('drops queued events when the tracker fails to load', () => {
        pageLoading();
        const tag = addTrackerTag();
        trackEvent('signup', { method: 'email', source: 'other' });
        tag.dispatchEvent(new Event('error'));

        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        tag.dispatchEvent(new Event('load'));
        expect(track).not.toHaveBeenCalled();

        trackEvent('study-started', { mode: 'matching', guest: false });
        expect(track).toHaveBeenCalledWith('study-started', {
            mode: 'matching',
            guest: false,
        });
    });

    test('gives up once the page has loaded without a tracker', () => {
        const tag = addTrackerTag();
        expect(document.readyState).toBe('complete');
        trackEvent('signup', { method: 'email', source: 'other' });

        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        tag.dispatchEvent(new Event('load'));
        expect(track).not.toHaveBeenCalled();
    });

    test('settles at page load when the tracker failed before the first event', () => {
        pageLoading();
        const tag = addTrackerTag();
        trackEvent('signup', { method: 'email', source: 'other' });
        trackEvent('set-created', { source: 'blank' });
        // The tag's error already fired; the page's load still comes.
        window.dispatchEvent(new Event('load'));

        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        tag.dispatchEvent(new Event('load'));
        expect(track).not.toHaveBeenCalled();

        // Nothing left waiting: the next event sends straight away.
        trackEvent('study-started', { mode: 'review', guest: false });
        expect(track).toHaveBeenCalledTimes(1);
    });

    test('event data is typed: a title is not allowed', () => {
        vi.stubGlobal('umami', { track: vi.fn() });
        // @ts-expect-error a title is not event data
        trackEvent('set-created', { source: 'blank', title: 'x' });
        trackEvent('study-started', {
            mode: 'review',
            guest: false,
            // @ts-expect-error a UUID is not event data
            studysetUUID: 'x',
        });
    });
});
