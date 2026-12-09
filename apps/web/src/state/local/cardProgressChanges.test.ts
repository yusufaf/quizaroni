import { describe, expect, it, vi } from 'vite-plus/test';
import {
    getCardProgressVersion,
    notifyCardProgressChanged,
    subscribeCardProgress,
} from './cardProgressChanges';

describe('cardProgressChanges', () => {
    it('bumps the version and calls subscribers on notify', () => {
        const listener = vi.fn();
        const unsubscribe = subscribeCardProgress(listener);
        const before = getCardProgressVersion();

        notifyCardProgressChanged();

        expect(getCardProgressVersion()).toBe(before + 1);
        expect(listener).toHaveBeenCalledTimes(1);
        unsubscribe();
    });

    it('stops calling a listener once it unsubscribes', () => {
        const listener = vi.fn();
        const unsubscribe = subscribeCardProgress(listener);
        unsubscribe();

        notifyCardProgressChanged();

        expect(listener).not.toHaveBeenCalled();
    });
});
