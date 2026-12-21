// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Studyset } from 'shared/types';
import SuggestedCards from './SuggestedCards';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
const updateStudyset = vi.hoisted(() => vi.fn());
vi.mock('state/api/studysetsAPI', () => ({
    useUpdateStudyset: () => ({
        mutateAsync: updateStudyset,
        isPending: false,
    }),
}));

describe('SuggestedCards', () => {
    it('keeps line breaks and wraps long words in card text (#413)', () => {
        render(
            <SuggestedCards
                cards={[
                    {
                        term: 't one\nt two\nt three',
                        definition: 'd one\nd two\nd three',
                    },
                ]}
                studyset={{ cards: [] } as unknown as Studyset}
            />
        );
        for (const text of [/t one t two t three/, /d one d two d three/]) {
            const style = getComputedStyle(screen.getByText(text));
            expect(style.whiteSpace).toBe('pre-wrap');
            expect(style.wordBreak).toBe('break-word');
        }
    });

    it('adds the cards to the copy it names as the base (#610)', async () => {
        const studyset = {
            studysetUUID: 'set-1',
            cards: [{ cardUUID: 'c1' }],
        } as unknown as Studyset;
        render(
            <SuggestedCards
                cards={[{ term: 'T', definition: 'D' }]}
                studyset={studyset}
            />
        );
        fireEvent.click(screen.getByRole('button'));
        await waitFor(() =>
            expect(updateStudyset).toHaveBeenCalledExactlyOnceWith({
                studysetUUID: 'set-1',
                updates: {
                    cards: [
                        studyset.cards[0],
                        expect.objectContaining({ term: 'T', definition: 'D' }),
                    ],
                },
                base: studyset,
            })
        );
    });
});
