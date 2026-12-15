// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { cleanup, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { createLightTheme } from 'shared/theme/themes';
import type { Card } from 'shared/types';
import { useMasteryCounts } from 'shared/hooks/useMasteryCounts';
import MasteryBreakdown from './MasteryBreakdown';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: { count?: number }) =>
            o?.count === undefined ? k : `${k}:${o.count}`,
    }),
}));
vi.mock('shared/hooks/useMasteryCounts', () => ({
    useMasteryCounts: vi.fn(),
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
const CARDS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map(card);
const counts = vi.mocked(useMasteryCounts);

const renderBreakdown = (cards: Card[] = CARDS) =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <MasteryBreakdown studysetUUID="A" cards={cards} />
        </ThemeProvider>
    );

describe('MasteryBreakdown (#429)', () => {
    beforeEach(() => {
        cleanup();
        counts.mockReset();
    });

    it('lists each level under its label, review counted as learning', () => {
        counts.mockReturnValue({ new: 2, learning: 1, review: 2, mastered: 1 });
        const { container } = renderBreakdown();

        const list = screen.getByRole('list', { name: 'mastery.label' });
        expect(
            within(list)
                .getAllByRole('listitem')
                .map((item) => item.textContent)
        ).toEqual([
            'mastery.new:2',
            'mastery.learning:3',
            'mastery.mastered:1',
        ]);
        expect(container.querySelectorAll('[aria-hidden="true"]').length).toBe(
            4
        );
    });

    it('keeps a level with no cards in the list', () => {
        counts.mockReturnValue({ new: 6, learning: 0, review: 0, mastered: 0 });
        renderBreakdown();
        expect(screen.getByText('mastery.mastered:0')).toBeTruthy();
    });

    it('holds its place, hidden from screen readers, while loading', () => {
        counts.mockReturnValue('loading');
        const { container } = renderBreakdown();
        expect(screen.queryByRole('list')).toBeNull();
        expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe(
            'true'
        );
    });

    it('lays out a hidden legend at the widest count while loading (#530)', () => {
        counts.mockReturnValue('loading');
        const { container } = renderBreakdown();
        const legend = container.querySelector('ul');
        expect(legend && getComputedStyle(legend).visibility).toBe('hidden');
        expect(
            [...legend!.querySelectorAll('li')].map((li) => li.textContent)
        ).toEqual([
            'mastery.new:6',
            'mastery.learning:6',
            'mastery.mastered:6',
        ]);
    });

    it('renders nothing when the read failed', () => {
        counts.mockReturnValue('failed');
        const { container } = renderBreakdown();
        expect(container.firstChild).toBeNull();
    });

    it('renders nothing for a set with no cards', () => {
        counts.mockReturnValue({ new: 0, learning: 0, review: 0, mastered: 0 });
        const { container } = renderBreakdown([]);
        expect(container.firstChild).toBeNull();
    });
});
