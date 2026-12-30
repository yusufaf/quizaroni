// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { createLightTheme } from 'shared/theme/themes';
import NavBar from './NavBar';

const muiTheme = createLightTheme();

vi.mock('state/api/brandingAPI', () => ({
    useBranding: () => ({ name: null, logo: null }),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// Mocked like the other component tests until #102 moves them to MemoryRouter.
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
        useNavigate: () => vi.fn(),
        useLocation: () => ({ pathname: '/', state: null }),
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

vi.mock('state/api/teacherAPI', () => ({ useClassesEnabled: () => false }));
vi.mock('state/api/feedbackAPI', () => ({ useFeedbackEnabled: () => false }));
vi.mock('hooks/useLogout', () => ({ useLogout: () => vi.fn() }));
vi.mock('theme/useTheme', () => ({
    useTheme: () => ({ isDarkMode: false, toggleDarkMode: vi.fn(), muiTheme }),
}));
vi.mock('views/Profile/ProfileDropdown', () => ({ default: () => null }));
vi.mock('state/local/components/SyncStatusIndicator', () => ({
    SyncStatusIndicator: () => null,
}));
vi.mock('shared/components/StreakBadge/StreakBadge', () => ({
    default: () => null,
}));

const renderNavBar = () =>
    render(
        <ThemeProvider theme={muiTheme}>
            <NavBar />
        </ThemeProvider>
    );

describe('NavBar', () => {
    beforeEach(() => {
        isAuthenticated = true;
    });

    it('links to the import page next to Create Study Set', () => {
        renderNavBar();
        const link = screen.getByRole('link', { name: 'nav.import' });
        expect(link.getAttribute('href')).toBe('/import');
        const create = screen.getByRole('link', { name: 'nav.createStudySet' });
        expect(create.getAttribute('href')).toBe('/create');
        expect(link.previousElementSibling).toBe(create);
    });

    it('puts the header links in a labelled navigation landmark', () => {
        renderNavBar();
        const nav = screen.getByRole('navigation', {
            name: 'nav.primaryNavigation',
        });
        expect(
            nav.contains(screen.getByRole('link', { name: 'nav.home' }))
        ).toBe(true);
    });

    it('has no import link when signed out', () => {
        isAuthenticated = false;
        renderNavBar();
        expect(screen.queryByRole('link', { name: 'nav.import' })).toBeNull();
    });

    it('shows the picture only when signed in', () => {
        const { unmount } = renderNavBar();
        const picture = () => document.querySelector(`img[src="${PICTURE}"]`);
        expect(picture()).toBeTruthy();
        unmount();

        isAuthenticated = false;
        renderNavBar();
        expect(picture()).toBeNull();
    });
});
