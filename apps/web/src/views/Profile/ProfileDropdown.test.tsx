// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProfileDropdown from './ProfileDropdown';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

let session: { user: { role: string } | null } = { user: null };
vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => session,
}));

vi.mock('theme/useTheme', async () => {
    const { createTheme } = await import('@mui/material/styles');
    return { useTheme: () => ({ muiTheme: createTheme() }) };
});

let feedbackEnabled = false;
vi.mock('state/api/feedbackAPI', () => ({
    useFeedbackEnabled: () => feedbackEnabled,
}));

vi.mock('state/stores/global', () => ({
    useGlobalStore: () => ({ setFeedbackDialogOpen: vi.fn() }),
}));

const renderMenu = () => {
    const anchor = document.createElement('div');
    document.body.appendChild(anchor);
    render(
        <MemoryRouter>
            <ProfileDropdown
                dropdownRef={{ current: anchor }}
                showDropdown
                onClose={vi.fn()}
            />
        </MemoryRouter>
    );
};

beforeEach(() => {
    session = { user: null };
    feedbackEnabled = false;
});

describe('ProfileDropdown', () => {
    it('shows Admin to the instance admin', () => {
        session = { user: { role: 'admin' } };
        renderMenu();
        expect(
            screen
                .getByRole('menuitem', { name: 'menuItem' })
                .getAttribute('href')
        ).toBe('/admin');
    });

    it('hides Admin from other users', () => {
        session = { user: { role: 'user' } };
        renderMenu();
        expect(screen.queryByRole('menuitem', { name: 'menuItem' })).toBeNull();
        expect(
            screen
                .getByRole('menuitem', { name: 'nav.settings' })
                .getAttribute('href')
        ).toBe('/settings');
    });

    it('hides Feedback while the server takes none', () => {
        renderMenu();
        expect(
            screen.queryByRole('menuitem', { name: 'nav.feedback' })
        ).toBeNull();
    });

    it('shows Feedback when the server takes it', () => {
        feedbackEnabled = true;
        renderMenu();
        expect(
            screen.getByRole('menuitem', { name: 'nav.feedback' })
        ).toBeTruthy();
    });

    it('links to the docs in a new tab, announced as such', () => {
        renderMenu();
        const docs = screen.getByRole('menuitem', {
            name: /nav\.docs.*nav\.opensInNewTab/,
        });
        expect(docs.getAttribute('href')).toBe(
            'https://docs.quizaroni.com'
        );
        expect(docs.getAttribute('target')).toBe('_blank');
        expect(docs.getAttribute('rel')).toBe('noopener noreferrer');
        expect(docs.getAttribute('hreflang')).toBe('en');
    });

    it('links to what is new in a new tab, announced as such', () => {
        renderMenu();
        const link = screen.getByRole('menuitem', {
            name: /nav\.whatsNew.*nav\.opensInNewTab/,
        });
        expect(link.getAttribute('href')).toBe(
            'https://docs.quizaroni.com/whats-new/'
        );
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
        expect(link.getAttribute('hreflang')).toBe('en');
    });
});
