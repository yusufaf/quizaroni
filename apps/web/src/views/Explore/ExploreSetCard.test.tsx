// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vite-plus/test';
import { cleanup, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
    ExploreSetSummary,
    TextbookCredit,
} from '@quizaroni/shared-types';
import { createLightTheme } from 'shared/theme/themes';
import ExploreSetCard from './ExploreSetCard';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

// The Save and Report buttons read auth themselves (#140).
vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: false, signOut: vi.fn() }),
}));

vi.mock('react-router-dom', () => {
    const FakeLink = ({
        to,
        children,
        ...rest
    }: {
        to: string;
        children: React.ReactNode;
    }) => (
        <a href={to} {...rest}>
            {children}
        </a>
    );
    return { Link: FakeLink };
});

const UUID = '11111111-1111-4111-8111-111111111111';

const item = (
    overrides: Partial<ExploreSetSummary> = {}
): ExploreSetSummary => ({
    studysetUUID: UUID,
    title: 'Cell biology',
    description: 'Organelles',
    subject: 'math',
    termCount: 12,
    previews: Array.from({ length: 5 }, (_, i) => ({
        term: `Term ${i}`,
        definition: `Def ${i}`,
    })),
    username: 'turtles',
    publishedAt: '2026-10-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
});

const renderCard = (overrides: Partial<ExploreSetSummary> = {}) =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <QueryClientProvider client={new QueryClient()}>
                <ExploreSetCard item={item(overrides)} />
            </QueryClientProvider>
        </ThemeProvider>
    );

const credit = (title: string): TextbookCredit => ({
    provider: 'openstax',
    title,
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    url: `https://openstax.org/books/${title}/pages/1-introduction`,
});

const allStyles = () =>
    Array.from(document.querySelectorAll('style'))
        .map(
            (style) =>
                style.textContent ||
                Array.from(style.sheet?.cssRules ?? [])
                    .map((rule) => rule.cssText)
                    .join('')
        )
        .join('');

const escapeRegExp = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('ExploreSetCard', () => {
    it('titles the card with an H3 link to the set', () => {
        renderCard();
        const heading = screen.getByRole('heading', { level: 3 });
        expect(
            within(heading)
                .getByRole('link', { name: 'Cell biology' })
                .getAttribute('href')
        ).toBe(`/view/${UUID}`);
    });

    it("keeps the title as the card's first link", () => {
        renderCard();
        // Load more focuses a card's first link, which must stay the title.
        expect(screen.getAllByRole('link')[0]?.getAttribute('href')).toBe(
            `/view/${UUID}`
        );
    });

    it('offers Save and Report', () => {
        renderCard();
        expect(
            screen.getByRole('link', { name: 'save.cardLabel' })
        ).toBeTruthy();
        expect(
            screen.getByRole('link', { name: 'report.cardLabel' })
        ).toBeTruthy();
    });

    it('shows the subject eyebrow, and other for a retired subject', () => {
        const { unmount } = renderCard();
        expect(screen.getByText('common:subjects.math')).toBeTruthy();
        unmount();
        renderCard({ subject: 'astrology' as ExploreSetSummary['subject'] });
        expect(screen.getByText('common:subjects.other')).toBeTruthy();
    });

    it("links to the author's public profile only while it's on", () => {
        renderCard();
        expect(screen.getByText('@turtles').closest('a')).toBeNull();
        cleanup();
        renderCard({ authorProfile: { username: 'turtles', hasAvatar: true } });
        const link = screen.getByRole('link', { name: '@turtles' });
        expect(link.getAttribute('href')).toBe('/u/turtles');
    });

    it('lists the term previews', () => {
        renderCard();
        const previews = screen.getByRole('list', { name: 'tile.previews' });
        expect(within(previews).getAllByRole('listitem')).toHaveLength(5);
    });

    it('shows the description when there are no previews', () => {
        renderCard({ previews: [] });
        expect(screen.queryByRole('list')).toBeNull();
        expect(screen.getByText('Organelles')).toBeTruthy();
    });

    it('credits the author, or Anonymous without a username', () => {
        const { unmount } = renderCard();
        expect(screen.getByText('@turtles')).toBeTruthy();
        unmount();
        renderCard({ username: null });
        expect(screen.getByText('community.anonymous')).toBeTruthy();
    });

    it('marks up the publish date as a time', () => {
        const { container } = renderCard();
        expect(container.querySelector('time')?.getAttribute('dateTime')).toBe(
            '2026-10-01T00:00:00.000Z'
        );
    });

    it('turns off motion under reduced motion', () => {
        const { container } = renderCard();
        const article = container.querySelector('article')!;
        const cls = Array.from(article.classList).find((c) =>
            c.startsWith('css-')
        );
        expect(cls).toBeTruthy();
        expect(allStyles()).toMatch(
            new RegExp(
                `@media \\(prefers-reduced-motion: ?reduce\\) ?\\{[^@]*\\.${escapeRegExp(cls!)} ?\\{[^}]*animation: ?none`
            )
        );
    });

    it('names the textbook in plain text, adding no link', () => {
        renderCard();
        const links = screen.getAllByRole('link').length;
        expect(screen.queryByText(/setCredit/)).toBeNull();
        cleanup();

        renderCard({ credits: [credit('a')] });
        expect(screen.getByText('common:setCredit.short')).toBeTruthy();
        expect(screen.getAllByRole('link')).toHaveLength(links);
        cleanup();

        renderCard({ credits: [credit('a'), credit('b')] });
        expect(screen.getByText('common:setCredit.books')).toBeTruthy();
    });
});
