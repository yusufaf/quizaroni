import { expect, test } from 'vite-plus/test';
import { trackEvent } from './events';

test('trackEvent does nothing outside a browser', () => {
    expect(typeof window).toBe('undefined');
    expect(() =>
        trackEvent('signup', { method: 'email', source: 'other' })
    ).not.toThrow();
});
