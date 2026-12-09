// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { Card } from 'shared/types';
import { notifyCardProgressChanged } from 'state/local/cardProgressChanges';
import { cardProgressRepository } from 'state/local/repositories';
import { useReviewCounts } from './useReviewCounts';

vi.mock('state/local/repositories', () => ({
    cardProgressRepository: { getReviewState: vi.fn() },
}));

const card = (cardUUID: string): Card => ({
    cardUUID,
    term: cardUUID,
    definition: `${cardUUID} def`,
    categories: [],
    files: [],
    important: false,
    notes: [],
});

const CARDS = ['a1', 'a2', 'a3', 'a4'].map(card);
const repo = vi.mocked(cardProgressRepository);

describe('useReviewCounts (#428)', () => {
    afterEach(() => {
        cleanup();
        repo.getReviewState.mockReset();
    });

    it('counts due cards and new cards up to the limit', async () => {
        repo.getReviewState.mockResolvedValue({
            due: new Set(['a1']),
            studied: new Set(['a1', 'a2']),
        });
        const { result } = renderHook(() => useReviewCounts('A', CARDS, 1));

        await waitFor(() =>
            expect(result.current).toEqual({ dueCount: 1, newCount: 1 })
        );
        expect(repo.getReviewState.mock.calls).toEqual([['A']]);
    });

    it('stays at zero when the lookup fails', async () => {
        repo.getReviewState.mockRejectedValue(new Error('blocked'));
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { result } = renderHook(() =>
                useReviewCounts('A', CARDS, 20)
            );
            await waitFor(() => expect(logged).toHaveBeenCalled());
            expect(result.current).toEqual({ dueCount: 0, newCount: 0 });
        } finally {
            logged.mockRestore();
        }
    });

    it("drops the last set's counts while another set loads", async () => {
        repo.getReviewState.mockResolvedValueOnce({
            due: new Set(['a1']),
            studied: new Set(['a1']),
        });
        repo.getReviewState.mockReturnValueOnce(new Promise(() => {}));
        const { result, rerender } = renderHook(
            ({ id }) => useReviewCounts(id, CARDS, 20),
            { initialProps: { id: 'A' } }
        );
        await waitFor(() =>
            expect(result.current).toEqual({ dueCount: 1, newCount: 3 })
        );

        rerender({ id: 'B' });
        expect(result.current).toEqual({ dueCount: 0, newCount: 0 });
    });

    it('re-reads after progress changes (#430)', async () => {
        repo.getReviewState.mockResolvedValueOnce({
            due: new Set(['a1', 'a2']),
            studied: new Set(['a1', 'a2', 'a3']),
        });
        const { result } = renderHook(() => useReviewCounts('A', CARDS, 20));
        await waitFor(() =>
            expect(result.current).toEqual({ dueCount: 2, newCount: 1 })
        );

        repo.getReviewState.mockResolvedValueOnce({
            due: new Set(),
            studied: new Set(),
        });
        act(() => notifyCardProgressChanged());
        await waitFor(() =>
            expect(result.current).toEqual({ dueCount: 0, newCount: 4 })
        );
        expect(repo.getReviewState.mock.calls).toHaveLength(2);
    });
});
