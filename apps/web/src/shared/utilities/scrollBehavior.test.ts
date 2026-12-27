// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { scrollBehavior } from './scrollBehavior';

afterEach(() => vi.unstubAllGlobals());

describe('scrollBehavior', () => {
    it.each([
        [true, 'auto'],
        [false, 'smooth'],
    ])('with reduced motion %s it is %s', (matches, expected) => {
        vi.stubGlobal('matchMedia', (media: string) => ({
            matches: matches && media === '(prefers-reduced-motion: reduce)',
        }));
        expect(scrollBehavior()).toBe(expected);
    });
});
