// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { Card, UUID } from 'shared/types';
import type { MasteryLevel } from 'shared/utilities/srs';
import { notifyCardProgressChanged } from 'state/local/cardProgressChanges';
import { cardProgressRepository } from 'state/local/repositories';
import { useMasteryCounts } from './useMasteryCounts';

vi.mock('state/local/repositories', () => ({
    cardProgressRepository: { getMasteryForStudyset: vi.fn() },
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

const CARDS = ['a1', 'a2', 'a3'].map(card);
const repo = vi.mocked(cardProgressRepository);
const levels = (entries: Record<string, MasteryLevel>) =>
    new Map<UUID, MasteryLevel>(Object.entries(entries));

describe('useMasteryCounts (#429)', () => {
    afterEach(() => {
        cleanup();
        repo.getMasteryForStudyset.mockReset();
    });

    it('is loading until the read lands, then counts the cards', async () => {
        let resolve!: (value: Map<UUID, MasteryLevel>) => void;
        repo.getMasteryForStudyset.mockReturnValue(
            new Promise((r) => {
                resolve = r;
            })
        );
        const { result } = renderHook(() => useMasteryCounts('A', CARDS));
        expect(result.current).toBe('loading');

        resolve(levels({ a1: 'review', a2: 'mastered' }));
        await waitFor(() =>
            expect(result.current).toEqual({
                new: 1,
                learning: 0,
                review: 1,
                mastered: 1,
            })
        );
        expect(repo.getMasteryForStudyset.mock.calls).toEqual([['A']]);
    });

    it('is failed, and logs, when the read fails', async () => {
        repo.getMasteryForStudyset.mockRejectedValue(new Error('blocked'));
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { result } = renderHook(() => useMasteryCounts('A', CARDS));
            await waitFor(() => expect(result.current).toBe('failed'));
            expect(logged).toHaveBeenCalled();
        } finally {
            logged.mockRestore();
        }
    });

    it('keeps what it has when a later read fails', async () => {
        repo.getMasteryForStudyset.mockResolvedValueOnce(
            levels({ a1: 'mastered' })
        );
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { result } = renderHook(() => useMasteryCounts('A', CARDS));
            await waitFor(() =>
                expect(result.current).toMatchObject({ mastered: 1 })
            );
            repo.getMasteryForStudyset.mockRejectedValueOnce(new Error('lost'));
            act(() => notifyCardProgressChanged());
            await waitFor(() => expect(logged).toHaveBeenCalled());
            expect(result.current).toMatchObject({ mastered: 1 });
        } finally {
            logged.mockRestore();
        }
    });

    it('is loading for another set while it loads, even after a failure', async () => {
        repo.getMasteryForStudyset.mockRejectedValueOnce(new Error('blocked'));
        repo.getMasteryForStudyset.mockReturnValueOnce(new Promise(() => {}));
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { result, rerender } = renderHook(
                ({ id }) => useMasteryCounts(id, CARDS),
                { initialProps: { id: 'A' } }
            );
            await waitFor(() => expect(result.current).toBe('failed'));

            rerender({ id: 'B' });
            expect(result.current).toBe('loading');
        } finally {
            logged.mockRestore();
        }
    });

    it('reads again on remount, so a finished study session shows', async () => {
        repo.getMasteryForStudyset.mockResolvedValueOnce(levels({}));
        const first = renderHook(() => useMasteryCounts('A', CARDS));
        await waitFor(() =>
            expect(first.result.current).toMatchObject({ new: 3 })
        );
        first.unmount();

        repo.getMasteryForStudyset.mockResolvedValueOnce(
            levels({ a1: 'review' })
        );
        const second = renderHook(() => useMasteryCounts('A', CARDS));
        await waitFor(() =>
            expect(second.result.current).toEqual({
                new: 2,
                learning: 0,
                review: 1,
                mastered: 0,
            })
        );
        expect(repo.getMasteryForStudyset.mock.calls).toHaveLength(2);
    });

    it('recounts without reading again when a card is deleted', async () => {
        repo.getMasteryForStudyset.mockResolvedValue(
            levels({ a1: 'mastered', a3: 'review' })
        );
        const { result, rerender } = renderHook(
            ({ cards }) => useMasteryCounts('A', cards),
            { initialProps: { cards: CARDS } }
        );
        await waitFor(() =>
            expect(result.current).toMatchObject({ mastered: 1, review: 1 })
        );

        rerender({ cards: CARDS.filter((c) => c.cardUUID !== 'a1') });
        expect(result.current).toEqual({
            new: 1,
            learning: 0,
            review: 1,
            mastered: 0,
        });
        expect(repo.getMasteryForStudyset.mock.calls).toHaveLength(1);
    });

    it('re-reads after progress changes (#430)', async () => {
        repo.getMasteryForStudyset.mockResolvedValueOnce(
            levels({ a1: 'mastered', a2: 'review' })
        );
        const { result } = renderHook(() => useMasteryCounts('A', CARDS));
        await waitFor(() =>
            expect(result.current).toMatchObject({ mastered: 1, review: 1 })
        );

        repo.getMasteryForStudyset.mockResolvedValueOnce(levels({}));
        act(() => notifyCardProgressChanged());
        await waitFor(() =>
            expect(result.current).toEqual({
                new: 3,
                learning: 0,
                review: 0,
                mastered: 0,
            })
        );
        expect(repo.getMasteryForStudyset.mock.calls).toHaveLength(2);
    });

    it('re-reads when the page is shown again, keeping the old counts', async () => {
        repo.getMasteryForStudyset.mockResolvedValueOnce(levels({}));
        const { result } = renderHook(() => useMasteryCounts('A', CARDS));
        await waitFor(() => expect(result.current).toMatchObject({ new: 3 }));

        repo.getMasteryForStudyset.mockResolvedValueOnce(
            levels({ a1: 'mastered' })
        );
        act(() => {
            document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(result.current).toMatchObject({ new: 3 });
        await waitFor(() =>
            expect(result.current).toMatchObject({ new: 2, mastered: 1 })
        );
    });
});
