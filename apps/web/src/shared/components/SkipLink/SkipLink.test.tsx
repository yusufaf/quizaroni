// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AppMain from 'shared/components/AppMain/AppMain';
import SkipLink from './SkipLink';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const Where = () => <output>{JSON.stringify(useLocation())}</output>;

describe('SkipLink', () => {
    afterEach(cleanup);

    it('moves focus to main without navigating', () => {
        render(
            <MemoryRouter
                initialEntries={[
                    { pathname: '/view/1', state: { saved: true } },
                ]}
            >
                <SkipLink />
                <AppMain>
                    <Where />
                </AppMain>
            </MemoryRouter>
        );
        const before = screen.getByRole('status').textContent;
        fireEvent.click(
            screen.getByRole('link', { name: 'nav.skipToContent' })
        );
        expect(document.activeElement).toBe(screen.getByRole('main'));
        expect(screen.getByRole('status').textContent).toBe(before);
        expect(window.location.hash).toBe('');
    });
});
