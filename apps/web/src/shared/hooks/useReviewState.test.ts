// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { notifyCardProgressChanged } from 'state/local/cardProgressChanges';
import { cardProgressRepository } from 'state/local/repositories';
import { useReviewState, type ReviewState } from './useReviewState';

vi.mock('state/local/repositories', () => ({
    cardProgressRepository: { getReviewState: vi.fn() },
}));

const repo = vi.mocked(cardProgressRepository);
const state = (...due: string[]): ReviewState => ({
    due: new Set(due),
    studied: new Set(due),
    upcoming: new Map(),
});

describe('useReviewState', () => {
    const seen: unknown[] = [];
    const show = (id = 'A') => {
        seen.length = 0;
        return renderHook(
            (props: { id: string }) => {
                const current = useReviewState(props.id);
                seen.push(current);
                return current;
            },
            { initialProps: { id } }
        );
    };

    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        repo.getReviewState.mockReset();
    });

    it('is loading until the read lands, then the same object each render', async () => {
        const loaded = state('a1');
        repo.getReviewState.mockResolvedValue(loaded);
        const { result, rerender } = show();
        expect(result.current).toBe('loading');

        await waitFor(() => expect(result.current).toBe(loaded));
        rerender({ id: 'A' });
        expect(result.current).toBe(loaded);
        expect(repo.getReviewState.mock.calls).toEqual([['A']]);
    });

    it('is failed, and logs, when the read fails, then loading for another set', async () => {
        repo.getReviewState.mockRejectedValueOnce(new Error('blocked'));
        repo.getReviewState.mockReturnValueOnce(new Promise(() => {}));
        const { result, rerender } = show();
        await waitFor(() => expect(result.current).toBe('failed'));
        expect(console.error).toHaveBeenCalled();

        rerender({ id: 'B' });
        expect(result.current).toBe('loading');
    });

    it('keeps what it has when a later read fails', async () => {
        const loaded = state('a1');
        repo.getReviewState.mockResolvedValueOnce(loaded);
        const { result } = show();
        await waitFor(() => expect(result.current).toBe(loaded));

        repo.getReviewState.mockRejectedValueOnce(new Error('lost'));
        act(() => notifyCardProgressChanged());
        await waitFor(() => expect(console.error).toHaveBeenCalled());
        expect(result.current).toBe(loaded);
    });

    it.each([
        ['after progress changes (#430)', () => notifyCardProgressChanged()],
        [
            'when the page is shown again',
            () => document.dispatchEvent(new Event('visibilitychange')),
        ],
    ])('re-reads %s, without loading again', async (_when, trigger) => {
        const [before, after] = [state('a1'), state('a1', 'a2')];
        repo.getReviewState.mockResolvedValueOnce(before);
        const { result } = show();
        await waitFor(() => expect(result.current).toBe(before));

        repo.getReviewState.mockResolvedValueOnce(after);
        act(trigger);
        await waitFor(() => expect(result.current).toBe(after));
        expect(seen.slice(seen.indexOf(before))).not.toContain('loading');
    });
});
