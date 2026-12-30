// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import type { TextbookCredit } from '@quizaroni/shared-types';
import { SPANISH_CREDIT } from '../../../testing/textbookCredits';
import SetCredit from './SetCredit';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: object) => (o ? `${k} ${JSON.stringify(o)}` : k),
    }),
}));

const credit = (slug: string): TextbookCredit => ({
    provider: 'openstax',
    title: `Book ${slug}`,
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    url: `https://openstax.org/books/${slug}/pages/1-introduction`,
});
const credits = (count: number) =>
    Array.from({ length: count }, (_, i) => credit(`b${i}`));
const links = () =>
    screen.queryAllByRole('link').map((link) => link.getAttribute('href'));

describe('SetCredit', () => {
    it('shows nothing for a set without credits', () => {
        const { container } = render(<SetCredit credits={undefined} />);
        expect(container.innerHTML).toBe('');
    });

    it('names the book, links its license, and says it is free to read', () => {
        render(<SetCredit credits={credits(1)} />);
        expect(screen.getByText(/setCredit.from .*Book b0/)).toBeTruthy();
        expect(screen.getByText('Access for free at')).toBeTruthy();
        expect(links()).toEqual([credit('b0').licenseUrl, credit('b0').url]);
    });

    it('names the authors of a book that has them, but briefly while studying', () => {
        const { rerender } = render(<SetCredit credits={[SPANISH_CREDIT]} />);
        expect(
            screen.getByText(
                /setCredit.fromWords .*Zimotti, University of Iowa/
            )
        ).toBeTruthy();
        expect(screen.queryByText('Access for free at')).toBeNull();
        rerender(<SetCredit compact credits={[SPANISH_CREDIT]} />);
        expect(screen.queryByText(/Zimotti/)).toBeNull();
        expect(links()).toEqual([
            SPANISH_CREDIT.licenseUrl,
            SPANISH_CREDIT.url,
        ]);
    });

    it.each([
        ['full', 2, false],
        ['compact', 1, true],
    ] as const)('%s: collapses more than %i', (_name, shown, compact) => {
        const { unmount } = render(
            <SetCredit compact={compact} credits={credits(shown)} />
        );
        expect(screen.queryByRole('button')).toBeNull();
        expect(links()).toHaveLength(shown * 2);
        unmount();

        render(<SetCredit compact={compact} credits={credits(shown + 1)} />);
        const toggle = screen.getByRole('button', {
            name: new RegExp(`setCredit.sources.*${shown + 1}`),
        });
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(links()).toHaveLength(0);
        fireEvent.click(toggle);
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(links()).toHaveLength((shown + 1) * 2);
    });
});
