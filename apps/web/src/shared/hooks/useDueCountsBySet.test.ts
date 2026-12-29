// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { Studyset } from 'shared/types';
import { notifyCardProgressChanged } from 'state/local/cardProgressChanges';
import { cardProgressRepository } from 'state/local/repositories';
import { useDueCountsBySet } from './useDueCountsBySet';
import { useLastStudiedBySet } from './useLastStudiedBySet';

vi.mock('state/local/repositories', () => ({
    cardProgressRepository: {
        getDueCountsBySet: vi.fn(),
        getLastStudiedBySet: vi.fn(),
    },
}));

const repo = vi.mocked(cardProgressRepository);
const LIBRARY = [{ studysetUUID: 'A', cards: [] }] as unknown as Studyset[];

describe('Explore progress hooks reload after a pull (#289)', () => {
    afterEach(() => {
        cleanup();
        repo.getDueCountsBySet.mockReset();
        repo.getLastStudiedBySet.mockReset();
    });

    it('useDueCountsBySet re-reads when card progress changes', async () => {
        repo.getDueCountsBySet.mockResolvedValueOnce(new Map([['A', 1]]));
        const { result } = renderHook(() => useDueCountsBySet(LIBRARY));
        await waitFor(() => expect(result.current?.get('A')).toBe(1));

        repo.getDueCountsBySet.mockResolvedValueOnce(new Map([['A', 4]]));
        act(() => notifyCardProgressChanged());

        await waitFor(() => expect(result.current?.get('A')).toBe(4));
        expect(repo.getDueCountsBySet.mock.calls).toHaveLength(2);
    });

    it('useDueCountsBySet counts again when the student returns to the tab', async () => {
        repo.getDueCountsBySet.mockResolvedValueOnce(new Map());
        const { result } = renderHook(() => useDueCountsBySet(LIBRARY));
        await waitFor(() => expect(result.current?.size).toBe(0));

        repo.getDueCountsBySet.mockResolvedValueOnce(new Map([['A', 3]]));
        act(() => void document.dispatchEvent(new Event('visibilitychange')));

        await waitFor(() => expect(result.current?.get('A')).toBe(3));
    });

    it('useLastStudiedBySet re-reads when card progress changes', async () => {
        repo.getLastStudiedBySet.mockResolvedValueOnce(new Map([['A', 1]]));
        const { result } = renderHook(() => useLastStudiedBySet());
        await waitFor(() => expect(result.current?.get('A')).toBe(1));

        repo.getLastStudiedBySet.mockResolvedValueOnce(new Map([['A', 2]]));
        act(() => notifyCardProgressChanged());

        await waitFor(() => expect(result.current?.get('A')).toBe(2));
        expect(repo.getLastStudiedBySet.mock.calls).toHaveLength(2);
    });
});
