// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { useGlobalStore } from 'state/stores/global';
import NavDrawer from './NavDrawer';

const theme = createTheme();

vi.mock('state/api/brandingAPI', () => ({
    useBranding: () => ({ name: null, logo: null }),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// react-router-dom is mocked wholesale (not via vi.importActual) because
// this repo's react-router-dom@7 currently pulls in an internal
// react-router@8 dependency that requires a React 19 export (useOptimistic)
// not present in this app's React 18 - loading the real package throws in
// the jsdom test environment.
const navigateSpy = vi.fn();
vi.mock('react-router-dom', () => ({
    useNavigate: () => navigateSpy,
    useLocation: () => ({ pathname: '/', state: null }),
    NavLink: ({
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
    ),
    // NavStyles.tsx (imported by NavDrawer) also styles Link even though
    // NavDrawer doesn't render it - stub it too since the module import
    // itself is evaluated.
    Link: ({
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
    ),
}));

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

let classesEnabled = false;
vi.mock('state/api/teacherAPI', () => ({
    useClassesEnabled: () => classesEnabled,
}));

let feedbackEnabled = false;
vi.mock('state/api/feedbackAPI', () => ({
    useFeedbackEnabled: () => feedbackEnabled,
}));

const handleLogout = vi.fn();
vi.mock('hooks/useLogout', () => ({
    useLogout: () => handleLogout,
}));

// DarkModeToggleButton reads theme/useTheme, which throws outside
// CustomThemeProvider - stub it rather than wrapping the whole tree in the
// real provider, which the drawer's other pieces don't need.
vi.mock('theme/useTheme', () => ({
    useTheme: () => ({ isDarkMode: false, toggleDarkMode: vi.fn() }),
}));

const setup = () =>
    render(
        <ThemeProvider theme={theme}>
            <NavDrawer />
        </ThemeProvider>
    );

const openDrawer = () => {
    fireEvent.click(screen.getByRole('button', { name: 'nav.openMenu' }));
};

describe('NavDrawer', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        isAuthenticated = true;
        classesEnabled = false;
        feedbackEnabled = false;
        useGlobalStore.setState({ feedbackDialogOpen: false });
    });

    it('the hamburger has an accessible name and toggles aria-expanded', () => {
        setup();
        const hamburger = screen.getByRole('button', { name: 'nav.openMenu' });
        expect(hamburger.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(hamburger);
        expect(hamburger.getAttribute('aria-expanded')).toBe('true');
    });

    it('shows Logout and no auth buttons when authenticated', () => {
        setup();
        openDrawer();
        expect(screen.getByText('nav.logout')).toBeTruthy();
        expect(screen.queryByText('nav.login')).toBeNull();
        expect(screen.queryByText('nav.signup')).toBeNull();
    });

    it('shows Login and Sign up, and no Logout, when logged out', () => {
        isAuthenticated = false;
        setup();
        openDrawer();
        expect(screen.getByText('nav.login')).toBeTruthy();
        expect(screen.getByText('nav.signup')).toBeTruthy();
        expect(screen.queryByText('nav.logout')).toBeNull();
    });

    it('calls the logout hook when Logout is clicked', () => {
        setup();
        openDrawer();
        fireEvent.click(screen.getByText('nav.logout'));
        expect(handleLogout).toHaveBeenCalledTimes(1);
    });

    it('shows Classes only while classrooms are on', () => {
        setup();
        openDrawer();
        expect(screen.queryByText('nav.classes')).toBeNull();
    });

    it('links to Classes when classrooms are on', () => {
        classesEnabled = true;
        setup();
        openDrawer();
        expect(
            screen.getByText('nav.classes').closest('a')?.getAttribute('href')
        ).toBe('/classes');
    });

    it('links to the import page when signed in', () => {
        setup();
        openDrawer();
        expect(
            screen.getByText('nav.import').closest('a')?.getAttribute('href')
        ).toBe('/import');
    });

    it('hides Import when signed out', () => {
        isAuthenticated = false;
        setup();
        openDrawer();
        expect(screen.queryByText('nav.import')).toBeNull();
    });

    it('hides Feedback while the server takes none', () => {
        setup();
        openDrawer();
        expect(screen.queryByText('nav.feedback')).toBeNull();
    });

    it('hides Feedback when signed out', () => {
        isAuthenticated = false;
        feedbackEnabled = true;
        setup();
        openDrawer();
        expect(screen.queryByText('nav.feedback')).toBeNull();
    });

    it('opens the feedback dialog when the server takes feedback', () => {
        feedbackEnabled = true;
        setup();
        openDrawer();
        fireEvent.click(screen.getByText('nav.feedback'));
        expect(useGlobalStore.getState().feedbackDialogOpen).toBe(true);
    });

    it('shows the picture only when signed in', () => {
        const { unmount } = setup();
        openDrawer();
        const picture = () => document.querySelector(`img[src="${PICTURE}"]`);
        expect(picture()).toBeTruthy();
        unmount();

        isAuthenticated = false;
        setup();
        openDrawer();
        expect(picture()).toBeNull();
    });

    it('links to what is new in a new tab, announced as such', () => {
        isAuthenticated = false;
        setup();
        openDrawer();
        const link = screen.getByRole('link', {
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
