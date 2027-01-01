// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import type { ComponentProps } from 'react';
import { createLightTheme } from 'shared/theme/themes';
import type { Card } from 'shared/types';
import { useStudySettingsStore } from 'state/stores/studySettings';
import { useReviewCounts } from 'shared/hooks/useReviewCounts';
import MasteryBreakdown from 'views/ViewStudySet/MasteryBreakdown/MasteryBreakdown';
import StudyModesGrid from './StudyModesGrid';

const navigate = vi.fn();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => navigate,
    Link: () => null,
    NavLink: () => null,
}));
vi.mock('views/ViewStudySet/MasteryBreakdown/MasteryBreakdown', () => ({
    default: vi.fn(() => null),
}));
vi.mock('shared/hooks/useReviewCounts', () => ({
    useReviewCounts: vi.fn(() => ({ dueCount: 3, newCount: 20 })),
}));

const SET = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const card = (cardUUID: string, important = false): Card => ({
    cardUUID,
    term: cardUUID,
    definition: `${cardUUID} def`,
    categories: [],
    files: [],
    important,
    notes: [],
});
const CARDS = [card('c1', true), card('c2'), card('c3', true)];

const renderGrid = (props: ComponentProps<typeof StudyModesGrid>) =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <StudyModesGrid {...props} />
        </ThemeProvider>
    );

describe('StudyModesGrid card filter (#424)', () => {
    beforeEach(() => {
        cleanup();
        navigate.mockClear();
    });

    it('opens a mode with the set page subset and says so', () => {
        renderGrid({
            studysetUUID: SET,
            cards: CARDS,
            cardFilter: { kind: 'starred' },
        });
        fireEvent.click(screen.getByText('modes.flashcards.title'));
        expect(navigate).toHaveBeenCalledWith(
            `/study/${SET}/flashcards?cards=starred`
        );
        expect(screen.getByText('scope.starred')).toBeTruthy();
    });

    it('opens a mode with the whole set and no caption by default', () => {
        renderGrid({ studysetUUID: SET, cards: CARDS });
        fireEvent.click(screen.getByText('modes.matching.title'));
        expect(navigate).toHaveBeenCalledWith(`/study/${SET}/matching`);
        expect(screen.queryByText(/^scope\./)).toBeNull();
    });
});

describe('StudyModesGrid keyboard access (#400)', () => {
    beforeEach(() => {
        cleanup();
        navigate.mockClear();
    });

    it('each mode is a button named by its title and described by its blurb', () => {
        renderGrid({ studysetUUID: SET, cards: CARDS });
        expect(screen.getAllByRole('button')).toHaveLength(5);
        const tile = screen.getByRole('button', {
            name: 'modes.flashcards.title',
            description: 'modes.flashcards.description',
        });
        expect(tile.hasAttribute('aria-disabled')).toBe(false);
    });

    it('each tile is a single Tab stop', () => {
        const { container } = renderGrid({ studysetUUID: SET, cards: CARDS });
        const tiles = screen.getAllByRole('button');
        expect(tiles.map((tile) => tile.tabIndex)).toEqual([0, 0, 0, 0, 0]);
        expect(container.querySelectorAll('button [tabindex]')).toHaveLength(0);
    });

    it('a locked tile stays focusable, says it is disabled and why, and does nothing', () => {
        renderGrid({ studysetUUID: SET, cards: [] });
        const tiles = screen.getAllByRole('button');
        expect(tiles).toHaveLength(5);
        for (const tile of tiles) {
            expect(tile.getAttribute('aria-disabled')).toBe('true');
            expect(tile.tabIndex).toBe(0);
        }
        fireEvent.click(
            screen.getByRole('button', {
                name: 'modes.flashcards.title',
                description: 'addCardsToUnlock',
            })
        );
        expect(navigate).not.toHaveBeenCalled();
    });
});

describe('StudyModesGrid review counts (#428)', () => {
    beforeEach(() => {
        cleanup();
        useStudySettingsStore.setState({ byMode: {} });
        vi.mocked(useReviewCounts).mockClear();
    });

    it('counts only the cards of the tab, up to the new card limit', () => {
        renderGrid({
            studysetUUID: SET,
            cards: CARDS,
            cardFilter: { kind: 'starred' },
        });
        expect(useReviewCounts).toHaveBeenLastCalledWith(
            SET,
            [CARDS[0], CARDS[2]],
            20
        );
        expect(screen.getByText('review.dueCount')).toBeTruthy();
        expect(screen.getByText('review.newCount')).toBeTruthy();
    });

    it.each(['loading', 'failed'] as const)(
        'says Review Due, not zero cards due, when the counts are %s',
        (counts) => {
            vi.mocked(useReviewCounts).mockReturnValueOnce(counts);
            renderGrid({ studysetUUID: SET, cards: CARDS });
            expect(
                screen.getByRole('button', { name: 'review.due' })
            ).toBeTruthy();
            expect(screen.queryByText('review.dueCount')).toBeNull();
        }
    );

    it("uses Review's remembered limit", () => {
        useStudySettingsStore.setState({
            byMode: { review: { newCardsPerSession: 5 } },
        });
        renderGrid({ studysetUUID: SET, cards: CARDS });
        expect(useReviewCounts).toHaveBeenLastCalledWith(SET, CARDS, 5);
    });
});

describe('StudyModesGrid mastery breakdown (#429)', () => {
    beforeEach(() => {
        cleanup();
        vi.mocked(MasteryBreakdown).mockClear();
    });

    it('covers the whole set, whatever the tab', () => {
        renderGrid({
            studysetUUID: SET,
            cards: CARDS,
            cardFilter: { kind: 'starred' },
        });
        // React passes a second argument, so match on the props alone.
        const props = vi.mocked(MasteryBreakdown).mock.lastCall?.[0];
        expect(props?.cards).toBe(CARDS);
        expect(props?.studysetUUID).toBe(SET);
    });

    it('is left out for a set with no cards', () => {
        renderGrid({ studysetUUID: SET, cards: [] });
        expect(MasteryBreakdown).not.toHaveBeenCalled();
    });
});
