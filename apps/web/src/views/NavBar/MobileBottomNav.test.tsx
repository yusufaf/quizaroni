// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import MobileBottomNav from './MobileBottomNav';

const theme = createTheme();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// react-router-dom is mocked wholesale (not via vi.importActual) because
// this repo's react-router-dom@7 currently pulls in an internal
// react-router@8 dependency that requires a React 19 export (useOptimistic)
// not present in this app's React 18 - loading the real package throws in
// the jsdom test environment. `Link` renders as a plain anchor so
// getByRole('link') / aria-current / href assertions still work; `to` is
// forwarded verbatim since the component only ever passes string paths.
let pathname = '/';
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
    return {
        useLocation: () => ({ pathname }),
        // NavStyles.tsx (imported transitively via BottomNavPaper) also
        // styles NavLink for the desktop nav - stub it too even though this
        // component doesn't render it, since the module import is evaluated.
        Link: FakeLink,
        NavLink: FakeLink,
    };
});

let isAuthenticated = true;
vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated, signOut: vi.fn() }),
}));

const PICTURE = '/api/files/avatars/u1/picture';
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({
        data: {
            user: {
                username: 'yara',
                metadata: { avatar: { type: 'upload', value: PICTURE } },
            },
        },
    }),
}));

const setup = (path: string) => {
    pathname = path;
    return render(
        <ThemeProvider theme={theme}>
            <MobileBottomNav />
        </ThemeProvider>
    );
};

describe('MobileBottomNav', () => {
    beforeEach(() => {
        isAuthenticated = true;
    });

    it('renders the primary-navigation landmark', () => {
        setup('/');
        expect(
            screen.getByRole('navigation', { name: 'nav.primaryNavigation' })
        ).toBeTruthy();
    });

    it('shows Settings when authenticated', () => {
        setup('/');
        expect(
            screen
                .getByRole('link', { name: 'nav.settings' })
                .getAttribute('href')
        ).toBe('/settings');
        expect(screen.queryByRole('link', { name: 'nav.login' })).toBeNull();
    });

    it('shows Login (not Settings) when logged out', () => {
        isAuthenticated = false;
        setup('/');
        const loginLink = screen.getByRole('link', { name: 'nav.login' });
        expect(loginLink).toBeTruthy();
        expect(loginLink.getAttribute('href')).toBe('/login');
        expect(screen.queryByRole('link', { name: 'nav.settings' })).toBeNull();
    });

    it('marks only the active tab with aria-current', () => {
        setup('/explore');
        expect(
            screen
                .getByRole('link', { name: 'nav.explore' })
                .getAttribute('aria-current')
        ).toBe('page');
        expect(
            screen
                .getByRole('link', { name: 'nav.home' })
                .getAttribute('aria-current')
        ).toBeNull();
    });

    it.each([true, false])(
        'links Create to the blank editor (signed in: %s)',
        (signedIn) => {
            isAuthenticated = signedIn;
            setup('/explore');
            expect(
                screen
                    .getByRole('link', { name: 'nav.create' })
                    .getAttribute('href')
            ).toBe('/create');
        }
    );

    it('renders nothing on study routes', () => {
        const { container } = setup('/study/abc/flashcards');
        expect(
            container.querySelector('[aria-label="nav.primaryNavigation"]')
        ).toBeNull();
    });

    it('zeroes --bottom-nav-height on study routes so AppWrapper padding and the FABs collapse too, and restores it off study routes', () => {
        const root = document.documentElement;
        const { unmount, rerender } = setup('/study/abc/flashcards');
        expect(root.style.getPropertyValue('--bottom-nav-height')).toBe('0px');

        pathname = '/explore';
        rerender(
            <ThemeProvider theme={theme}>
                <MobileBottomNav />
            </ThemeProvider>
        );
        expect(root.style.getPropertyValue('--bottom-nav-height')).toBe('');

        unmount();
        expect(root.style.getPropertyValue('--bottom-nav-height')).toBe('');
    });

    it('shows the picture only when signed in', () => {
        const { unmount } = setup('/');
        const picture = () => document.querySelector(`img[src="${PICTURE}"]`);
        expect(picture()).toBeTruthy();
        unmount();

        isAuthenticated = false;
        setup('/');
        expect(picture()).toBeNull();
    });
});
