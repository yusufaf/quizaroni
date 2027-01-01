// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import type { ComponentProps } from 'react';
import { useMasteryCounts } from 'shared/hooks/useMasteryCounts';
import { useReviewState, type ReviewState } from 'shared/hooks/useReviewState';
import { createLightTheme } from 'shared/theme/themes';
import type { Card } from 'shared/types';
import StudyPanel from './StudyPanel';

const navigate = vi.fn();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: { count?: number; when?: string }) =>
            [k, o?.count, o?.when].filter((v) => v !== undefined).join('|'),
        i18n: { language: 'en', resolvedLanguage: 'en' },
    }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => navigate,
    Link: () => null,
    NavLink: () => null,
}));
vi.mock('shared/hooks/useReviewState', () => ({ useReviewState: vi.fn() }));
vi.mock('shared/hooks/useMasteryCounts', () => ({
    useMasteryCounts: vi.fn(),
}));

const SET = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const card = (cardUUID: string, important = false): Card => ({
    cardUUID,
    term: cardUUID,
    definition: cardUUID,
    categories: [],
    files: [],
    important,
    notes: [],
});
const CARDS = [card('a', true), card('b'), card('c')];

const reviewState = (
    due: string[],
    studied: string[],
    upcoming: [string, string][] = []
): ReviewState => ({
    due: new Set(due),
    studied: new Set(studied),
    upcoming: new Map(upcoming),
});

type Props = ComponentProps<typeof StudyPanel>;
const panel = (props: Partial<Props> = {}) => (
    <ThemeProvider theme={createLightTheme()}>
        <StudyPanel
            studysetUUID={SET}
            cards={CARDS}
            cardFilter={{ kind: 'all' }}
            hasCategories={false}
            isLoading={false}
            {...props}
        />
    </ThemeProvider>
);
const status = () => within(screen.getByTestId('study-status'));
const review = () => screen.queryByRole('button', { name: /^panel\.review/ });

beforeEach(() => {
    navigate.mockClear();
    vi.mocked(useReviewState).mockReturnValue(reviewState(['a'], ['a', 'b']));
    vi.mocked(useMasteryCounts).mockReturnValue({
        new: 1,
        learning: 1,
        review: 0,
        mastered: 1,
    });
});
afterEach(() => vi.useRealTimers());

describe('StudyPanel', () => {
    it('is a region with the due cards, the new ones and a review button', () => {
        render(panel());
        expect(
            screen.getByRole('region', { name: 'common:publicView.studyTitle' })
        ).toBeTruthy();
        expect(status().getByText('review.dueCount|1')).toBeTruthy();
        expect(status().getByText('review.newCount|1')).toBeTruthy();
        fireEvent.click(
            screen.getByRole('button', { name: 'panel.reviewCount|2' })
        );
        expect(navigate).toHaveBeenCalledWith(`/study/${SET}/review`);
    });

    it('leads with the new cards when none are due', () => {
        vi.mocked(useReviewState).mockReturnValue(reviewState([], ['a']));
        render(panel());
        expect(status().getAllByText(/^review\./)).toHaveLength(1);
        expect(status().getByText('review.newCount|2')).toBeTruthy();
        expect(
            screen.getByRole('button', { name: 'panel.reviewCount|2' })
        ).toBeTruthy();
    });

    it.each([
        ['later today', new Date(2026, 9, 1, 22), 'panel.nextReviewToday|1'],
        ['tomorrow', new Date(2026, 9, 2, 8), 'panel.nextReview|1|tomorrow'],
        ['in days', new Date(2026, 9, 5, 8), 'panel.nextReview|1|in 4 days'],
    ])('says when cards come back: %s', (_name, at, text) => {
        vi.useFakeTimers({ now: new Date(2026, 9, 1, 12) });
        vi.mocked(useReviewState).mockReturnValue(
            reviewState([], ['a', 'b', 'c'], [['a', at.toISOString()]])
        );
        render(panel());
        expect(status().getByText('review.caughtUp')).toBeTruthy();
        expect(status().getByText(text)).toBeTruthy();
        expect(review()).toBeNull();
    });

    it('promises no next review when nothing is scheduled', () => {
        vi.mocked(useReviewState).mockReturnValue(
            reviewState([], ['a', 'b', 'c'])
        );
        render(panel());
        expect(status().getByText('review.caughtUp')).toBeTruthy();
        expect(status().queryByText(/^panel\.nextReview/)).toBeNull();
    });

    it('never says zero cards due while the counts load', () => {
        vi.mocked(useReviewState).mockReturnValue('loading');
        render(panel());
        expect(status().queryByText(/^review\./)).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'panel.review' }));
        expect(navigate).toHaveBeenCalledWith(`/study/${SET}/review`);
    });

    it('keeps Review and drops the mastery when the read failed', () => {
        vi.mocked(useReviewState).mockReturnValue('failed');
        render(panel());
        expect(status().getByText('review.due')).toBeTruthy();
        expect(
            screen.getByRole('button', { name: 'panel.review' })
        ).toBeTruthy();
        expect(screen.queryByText(/^mastery\./)).toBeNull();
    });

    it('studies only the cards of the tab, with the whole set in the mastery', () => {
        render(panel({ cardFilter: { kind: 'starred' } }));
        expect(status().getByText('review.dueCount|1')).toBeTruthy();
        fireEvent.click(
            screen.getByRole('button', { name: 'panel.reviewCount|1' })
        );
        expect(navigate).toHaveBeenLastCalledWith(
            `/study/${SET}/review?cards=starred`
        );
        fireEvent.click(
            screen.getByRole('button', { name: 'modes.flashcards.title' })
        );
        expect(navigate).toHaveBeenLastCalledWith(
            `/study/${SET}/flashcards?cards=starred`
        );
        expect(vi.mocked(useMasteryCounts).mock.lastCall).toEqual([SET, CARDS]);
        expect(
            screen.getByRole('list', { name: 'mastery.labelWholeSet' })
        ).toBeTruthy();
    });

    it('goes straight from one tab to another, without loading', () => {
        const { rerender } = render(panel());
        rerender(panel({ cardFilter: { kind: 'starred' } }));
        expect(status().getByText('review.dueCount|1')).toBeTruthy();
        expect(
            screen.getByRole('button', { name: 'panel.reviewCount|1' })
        ).toBeTruthy();
    });

    it('turns the modes off on a tab with no cards, and says why', () => {
        render(panel({ cards: [card('a')], cardFilter: { kind: 'starred' } }));
        expect(status().getByText('panel.noImportant')).toBeTruthy();
        expect(review()).toBeNull();
        const modes = screen.getAllByRole('button', {
            description: 'panel.noImportantHint',
        });
        expect(modes).toHaveLength(4);
        for (const mode of modes) {
            expect(mode.getAttribute('aria-disabled')).toBe('true');
            expect(mode.tabIndex).toBe(0);
            fireEvent.click(mode);
        }
        expect(navigate).not.toHaveBeenCalled();
    });

    it('offers to add cards to an empty set', () => {
        render(panel({ cards: [] }));
        expect(status().getByText('panel.noCards')).toBeTruthy();
        expect(review()).toBeNull();
        expect(screen.queryByText(/^mastery\./)).toBeNull();
        expect(
            screen.getAllByRole('button', { description: 'addCardsToUnlock' })
        ).toHaveLength(4);
        fireEvent.click(
            screen.getByRole('button', { name: 'common:viewStudySet.addCards' })
        );
        expect(navigate).toHaveBeenCalledWith(`/edit/${SET}`);
    });

    it('has the title as its only heading, whatever it reserves space for', () => {
        render(panel({ hasCategories: true }));
        expect(screen.getAllByRole('heading')).toHaveLength(1);
        expect(
            screen.getByRole('heading', {
                level: 2,
                name: 'common:publicView.studyTitle',
            })
        ).toBeTruthy();
    });
});
