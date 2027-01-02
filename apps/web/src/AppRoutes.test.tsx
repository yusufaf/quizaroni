// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import AppRoutes from './AppRoutes';

const auth = { isAuthenticated: false, mustChangePassword: false };
vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({
        isAuthenticated: auth.isAuthenticated,
        mustChangePassword: auth.mustChangePassword,
        signOut: vi.fn(),
    }),
}));

// Each view is a text stub; this test is only about which one a path reaches.
vi.mock('views/Landing/Landing', () => ({ default: () => 'landing page' }));
vi.mock('views/Login/LoginForm', () => ({
    default: function LoginStub() {
        const state = useLocation().state as { from?: string } | null;
        return (
            <>
                login page
                <span>from:{state?.from ?? 'none'}</span>
            </>
        );
    },
}));
vi.mock('views/Signup/SignupForm', () => ({ default: () => 'signup page' }));
vi.mock('views/ForgotPassword/ForgotPasswordForm', () => ({
    default: () => 'forgot page',
}));
vi.mock('views/ResetPassword/ResetPasswordForm', () => ({
    default: () => 'reset page',
}));
vi.mock('views/Admin/Admin', () => ({ default: () => 'admin page' }));
vi.mock('views/Home/Home', () => ({ default: () => 'home page' }));
// Numbers each editor instance, and can leave for /create like the `c` key.
const editors = vi.hoisted(() => ({ count: 0 }));
vi.mock('views/Create/CreateSet', () => ({
    default: function CreateSetStub() {
        const [n] = useState(() => ++editors.count);
        const navigate = useNavigate();
        return (
            <button onClick={() => void navigate('/create')}>editor {n}</button>
        );
    },
}));
vi.mock('views/Profile/Profile', () => ({
    default: function SettingsStub() {
        const { pathname, search, hash } = useLocation();
        return (
            <>
                settings page
                <span>at:{pathname + search + hash}</span>
            </>
        );
    },
}));
vi.mock('views/ViewStudySet/ViewStudySet', () => ({
    default: () => 'view page',
}));
vi.mock('views/CombineSets/CombineSets', () => ({
    default: () => 'combine page',
}));
vi.mock('views/Import/Import', () => ({ default: () => 'import page' }));
vi.mock('views/Explore/Explore', () => ({ default: () => 'explore page' }));
vi.mock('views/Textbooks/Textbooks', () => ({ default: () => 'book list' }));
vi.mock('views/Textbooks/TextbookPage', () => ({
    default: () => 'book page',
}));
vi.mock('views/Textbooks/ChapterPage', () => ({
    default: () => 'chapter page',
}));
vi.mock('views/NotFound/NotFound', () => ({ default: () => 'not found' }));
vi.mock('views/Study/StudyMode', () => ({ default: () => 'study page' }));
vi.mock('views/PublicStudySet/PublicStudySet', () => ({
    default: () => 'public set page',
}));
vi.mock('views/Classes/Classes', () => ({ default: () => 'classes page' }));
vi.mock('views/ChangePassword/ChangePasswordForm', () => ({
    default: function ChangePasswordStub() {
        const state = useLocation().state as { from?: string } | null;
        return `change password page from:${state?.from ?? 'none'}`;
    },
}));

const renderAt = (path: string, state?: unknown) =>
    render(
        <MemoryRouter
            initialEntries={[
                state === undefined ? path : { pathname: path, state },
            ]}
        >
            <AppRoutes />
        </MemoryRouter>
    );

beforeEach(() => {
    auth.isAuthenticated = false;
    auth.mustChangePassword = false;
});

describe('AppRoutes', () => {
    describe('a temporary password (#275)', () => {
        beforeEach(() => {
            auth.isAuthenticated = true;
            auth.mustChangePassword = true;
        });

        it('sends the user to change it, remembering the page', async () => {
            renderAt('/classes');
            expect(
                await screen.findByText('change password page from:/classes')
            ).toBeTruthy();
        });

        it('passes on the destination that led to the login page', async () => {
            renderAt('/login', { from: '/classes/c1' });
            expect(
                await screen.findByText('change password page from:/classes/c1')
            ).toBeTruthy();
        });

        it('never returns to the login page itself', async () => {
            renderAt('/login');
            expect(
                await screen.findByText('change password page from:none')
            ).toBeTruthy();
        });

        it('leaves everyone else alone', async () => {
            auth.mustChangePassword = false;
            renderAt('/classes');
            expect(await screen.findByText('classes page')).toBeTruthy();
        });
    });

    // #139
    it('serves Explore to a logged-out visitor', async () => {
        renderAt('/explore');

        expect(await screen.findByText('explore page')).toBeTruthy();
        expect(screen.queryByText('login page')).toBeNull();
    });

    it('serves Explore when signed in', async () => {
        auth.isAuthenticated = true;
        renderAt('/explore');

        expect(await screen.findByText('explore page')).toBeTruthy();
    });

    it('still sends a logged-out visitor from a protected route to login', async () => {
        renderAt('/settings');

        expect(await screen.findByText('login page')).toBeTruthy();
        expect(screen.queryByText('settings page')).toBeNull();
    });

    // Drive backup emails sent before 0.14.0 link to /profile.
    it('sends the old /profile address to /settings, query and hash included', async () => {
        auth.isAuthenticated = true;
        renderAt('/profile?tab=Account&drive=connected#backup');

        expect(
            await screen.findByText(
                'at:/settings?tab=Account&drive=connected#backup'
            )
        ).toBeTruthy();
    });

    it('remembers the tab when /profile is opened logged out', async () => {
        renderAt('/profile?tab=Account');

        expect(
            await screen.findByText('from:/settings?tab=Account')
        ).toBeTruthy();
    });

    it.each([
        ['/forgot-password', 'forgot page'],
        ['/reset-password?token=abc', 'reset page'],
        ['/callback', 'not found'],
    ])('serves %s', async (path, page) => {
        renderAt(path);
        expect(await screen.findByText(page)).toBeTruthy();
    });

    it('serves the import page when signed in', async () => {
        auth.isAuthenticated = true;
        renderAt('/import');

        expect(await screen.findByText('import page')).toBeTruthy();
    });

    it.each([
        '/import',
        '/create',
        '/textbooks/algae/add',
    ])('sends a logged-out visitor to login and remembers %s', async (path) => {
        renderAt(path);

        expect(await screen.findByText('login page')).toBeTruthy();
        expect(screen.getByText(`from:${path}`)).toBeTruthy();
    });

    it.each([
        ['/textbooks', 'book list'],
        ['/textbooks/algae', 'book page'],
        ['/textbooks/algae/4', 'chapter page'],
    ])('serves %s to a logged-out visitor', async (path, page) => {
        renderAt(path);
        expect(await screen.findByText(page)).toBeTruthy();
    });

    it('serves the admin page when signed in', async () => {
        auth.isAuthenticated = true;
        renderAt('/admin');

        expect(await screen.findByText('admin page')).toBeTruthy();
    });

    it('sends a logged-out visitor from the admin page to login', async () => {
        renderAt('/admin');

        expect(await screen.findByText('login page')).toBeTruthy();
        expect(screen.queryByText('admin page')).toBeNull();
    });
});

describe('the set editor', () => {
    beforeEach(() => {
        auth.isAuthenticated = true;
        editors.count = 0;
    });

    it('starts a new editor when it moves to another set', async () => {
        renderAt('/edit/set-1');
        fireEvent.click(await screen.findByText('editor 1'));
        expect(await screen.findByText('editor 2')).toBeTruthy();
    });
});
