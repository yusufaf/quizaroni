// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import type { Studyset } from 'shared/types';
import SuggestedCards from './SuggestedCards';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('state/api/studysetsAPI', () => ({
    useUpdateStudyset: () => ({ mutateAsync: vi.fn(), isPending: false }),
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
});
