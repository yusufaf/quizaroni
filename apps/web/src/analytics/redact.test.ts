// @vitest-environment jsdom
import { describe, expect, test } from 'vite-plus/test';
import { UMAMI_BEFORE_SEND, redactUrl, umamiBeforeSend } from './redact';

const TOKEN = 'a'.repeat(43);

describe('redactUrl: /join paths', () => {
    test.each([
        [`https://h/join/invite/${TOKEN}`, 'https://h/join/invite'],
        ['https://h/join/ABCDEFGH', 'https://h/join'],
        [`/JOIN/Invite/${TOKEN}/`, '/join/invite'],
        ['/%6Aoin/abc', '/join'],
        ['/join/abc#x', '/join#x'],
    ])('%s -> %s', (input, expected) => {
        expect(redactUrl(input)).toBe(expected);
    });
});

describe('redactUrl: public profiles', () => {
    test.each([
        ['https://h/u/turtles', 'https://h/u'],
        ['/U/turtles/?x=1#y', '/u?x=1#y'],
        ['/u', '/u'],
        ['/users', '/users'],
    ])('%s -> %s', (input, expected) => {
        expect(redactUrl(input)).toBe(expected);
    });
});

describe('redactUrl: textbooks', () => {
    test.each([
        ['https://h/textbooks/algae-2e', 'https://h/textbooks'],
        ['https://h/textbooks/algae-2e/4', 'https://h/textbooks'],
        ['/textbooks?q=algae&subject=science', '/textbooks?subject=science'],
        ['/textbooks', '/textbooks'],
    ])('%s -> %s', (input, expected) => {
        expect(redactUrl(input)).toBe(expected);
    });
});

describe('redactUrl: share links', () => {
    const SHARE = '0123456789abcdef0123456789abcdef';
    test.each([
        [`https://h/view/${SHARE}`, 'https://h/view/link'],
        [`/view/${SHARE}/?x=1`, '/view/link/?x=1'],
        [`/study/${SHARE}/flashcards`, '/study/link/flashcards'],
        [`/VIEW/${SHARE.toUpperCase()}`, '/view/link'],
        [`/view/${SHARE}.`, '/view/link'],
        [`/view/%30${SHARE.slice(1)}`, '/view/link'],
    ])('%s -> %s', (input, expected) => {
        expect(redactUrl(input)).toBe(expected);
    });

    test.each([
        '/view/0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f',
        '/study/0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f/match',
    ])('%s keeps the id of a set', (input) => {
        expect(redactUrl(input)).toBe(input);
    });

    test('are left out of the referrer too', () => {
        expect(
            umamiBeforeSend('event', {
                url: 'https://h/login',
                referrer: `/view/${SHARE}`,
            })
        ).toEqual({ url: 'https://h/login', referrer: '/view/link' });
    });
});

describe('redactUrl: secret query params', () => {
    test.each([
        ['https://h/signUp?invite=T', 'https://h/signUp'],
        ['/signUp?invite=T&ref=x', '/signUp?ref=x'],
        ['/signUp?%69nvite=T', '/signUp'],
        ['https://h/reset-password?token=T', 'https://h/reset-password'],
        ['/import?token=T&x=1', '/import?x=1'],
    ])('%s -> %s', (input, expected) => {
        expect(redactUrl(input)).toBe(expected);
    });
});

describe('redactUrl: private query params', () => {
    test.each([
        ['https://h/?label=Ms%20Khan%20period%203', 'https://h/'],
        ['/?label=Bio&x=1', '/?x=1'],
        ['/study/abc/flashcards?category=My%20vocab', '/study/abc/flashcards'],
        [
            'https://h/explore?q=my%20search&subject=math',
            'https://h/explore?subject=math',
        ],
        ['/?unlabeled=1', '/?unlabeled=1'],
    ])('%s -> %s', (input, expected) => {
        expect(redactUrl(input)).toBe(expected);
    });
});

describe('redactUrl: inputs without an origin never gain one', () => {
    test.each([
        ['join/ABC', '/join'],
        ['?invite=T', '/'],
        ['//h/join/ABC', '//h/join'],
    ])('%s -> %s', (input, expected) => {
        expect(redactUrl(input)).toBe(expected);
    });
});

describe('redactUrl: everything else is returned as is', () => {
    test.each([
        'https://h/explore?subject=a%20b+c',
        'https://h/classes/abc',
        'https://h/',
        '',
        'https://mail.example.com/x',
        'about:blank',
        'mailto:a@b.c',
        '/join',
        '/join/',
        '/%E0%A4%A/x',
    ])('%s', (input) => {
        expect(redactUrl(input)).toBe(input);
    });
});

describe('umamiBeforeSend', () => {
    const base = {
        website: 'site',
        name: 'click',
        data: { a: 1 },
    };

    test.each(['event', 'identify', 'performance'])(
        'redacts url and referrer for %s sends',
        (type) => {
            const result = umamiBeforeSend(type, {
                ...base,
                url: `https://h/join/invite/${TOKEN}`,
                referrer: '/signUp?invite=U',
            });
            expect(result).toEqual({
                ...base,
                url: 'https://h/join/invite',
                referrer: '/signUp',
            });
        }
    );

    test.each(['event', 'identify', 'performance'])(
        'drops the page title, which can name a private set, from %s sends',
        (type) => {
            const result = umamiBeforeSend(type, {
                ...base,
                title: 'My private set',
                url: 'https://h/view/abc',
            });
            expect(result).toEqual({ ...base, url: 'https://h/view/abc' });
            expect(result && 'title' in result).toBe(false);
        }
    );

    test('strips an open folder from url and referrer', () => {
        expect(
            umamiBeforeSend('event', {
                url: 'https://h/?label=Bio',
                referrer: '/?label=Chem',
            })
        ).toEqual({ url: 'https://h/', referrer: '/' });
    });

    test('leaves a missing referrer missing', () => {
        const result = umamiBeforeSend('event', {
            ...base,
            url: 'https://h/join/ABC',
        });
        expect(result).toEqual({ ...base, url: 'https://h/join' });
        expect(result && 'referrer' in result).toBe(false);
    });

    test('passes other referrers through', () => {
        expect(
            umamiBeforeSend('event', {
                url: 'https://h/explore',
                referrer: 'about:blank',
            })
        ).toEqual({ url: 'https://h/explore', referrer: 'about:blank' });
    });

    test('returns a non-object payload unchanged', () => {
        expect(
            umamiBeforeSend(
                'event',
                null as unknown as Parameters<typeof umamiBeforeSend>[1]
            )
        ).toBeNull();
    });

    test('cancels the send when reading the payload throws', () => {
        const payload = {};
        Object.defineProperty(payload, 'url', {
            enumerable: true,
            get() {
                throw new Error('boom');
            },
        });
        expect(umamiBeforeSend('event', payload)).toBe(false);
    });
});

test('installRedaction puts the hook on window under the tag name', async () => {
    await import('./installRedaction');
    expect(
        (window as unknown as Record<string, unknown>)[UMAMI_BEFORE_SEND]
    ).toBe(umamiBeforeSend);
});
