// @vitest-environment jsdom
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HttpError } from 'state/api/apiClient';
import JoinClass from './JoinClass';

type Query = {
    data?: unknown;
    error?: unknown;
    isPending: boolean;
    isError: boolean;
};

const done = (data: unknown): Query => ({
    data,
    error: null,
    isPending: false,
    isError: false,
});
const failed = (status: number): Query => ({
    isPending: false,
    isError: true,
    error: new HttpError(status, 'x'),
});

const mocks = vi.hoisted(() => ({
    authenticated: false,
    registrationOpen: true,
    classesEnabled: true,
    preview: { isPending: true, isError: false } as Query,
    join: vi.fn(),
    joinError: null as unknown,
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('react-toastify', () => ({ toast: { success: vi.fn() } }));

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ isAuthenticated: mocks.authenticated }),
}));

vi.mock('state/api/authProvidersAPI', () => ({
    useAuthProviders: () => ({
        registrationOpen: mocks.registrationOpen,
        social: [],
    }),
}));

vi.mock('state/api/teacherAPI', () => ({
    useClassesEnabled: () => mocks.classesEnabled,
}));

vi.mock('state/api/classesAPI', () => ({
    useJoinPreview: () => mocks.preview,
    useJoinClass: () => ({
        mutateAsync: mocks.join,
        isPending: false,
        error: mocks.joinError,
    }),
}));

const PREVIEW = {
    class: { name: 'Biology', teacherName: 'Ms T' },
    classId: null,
};

beforeEach(() => {
    mocks.authenticated = false;
    mocks.registrationOpen = true;
    mocks.classesEnabled = true;
    mocks.preview = { isPending: true, isError: false };
    mocks.join.mockReset();
    mocks.join.mockResolvedValue({
        classId: 'c1',
        name: 'Biology',
        alreadyMember: false,
    });
    mocks.joinError = null;
});

const Where = () => {
    const { pathname, state } = useLocation();
    return (
        <p data-testid="where">
            {pathname}|{JSON.stringify(state ?? null)}
        </p>
    );
};

const renderPage = (state?: unknown, code = 'ABCDEFGH') =>
    render(
        <StrictMode>
            <MemoryRouter
                initialEntries={[{ pathname: `/join/${code}`, state }]}
            >
                <Routes>
                    <Route path="/join/:code" element={<JoinClass />} />
                    <Route path="*" element={<Where />} />
                </Routes>
            </MemoryRouter>
        </StrictMode>
    );

describe('JoinClass', () => {
    it('offers sign-up and log-in that come back to join', () => {
        mocks.preview = done(PREVIEW);
        renderPage();
        expect(
            screen.getByRole('heading', {
                name: 'classes.join.title:{"name":"Biology"}',
            })
        ).toBeTruthy();
        fireEvent.click(
            screen.getByRole('link', { name: 'classes.join.signUp' })
        );
        expect(screen.getByTestId('where').textContent).toBe(
            '/signUp|{"from":"/join/ABCDEFGH","joinClass":true}'
        );
    });

    it('offers only log-in when registration is closed', () => {
        mocks.preview = done(PREVIEW);
        mocks.registrationOpen = false;
        renderPage();
        expect(
            screen.queryByRole('link', { name: 'classes.join.signUp' })
        ).toBeNull();
        expect(screen.getByText('classes.join.inviteOnly')).toBeTruthy();
        fireEvent.click(
            screen.getByRole('link', { name: 'classes.join.logIn' })
        );
        expect(screen.getByTestId('where').textContent).toBe(
            '/login|{"from":"/join/ABCDEFGH","joinClass":true}'
        );
    });

    it('is a not-found page for an anonymous visitor with a wrong code', () => {
        mocks.preview = failed(404);
        renderPage();
        expect(screen.getByText('notFound.title')).toBeTruthy();
    });

    it('is a not-found page for a malformed code', () => {
        renderPage(undefined, 'nope');
        expect(screen.getByText('notFound.title')).toBeTruthy();
    });

    it('tells a signed-in user no class matches', () => {
        mocks.authenticated = true;
        mocks.preview = failed(404);
        renderPage();
        expect(screen.getByText('classes.join.noMatch')).toBeTruthy();
    });

    it('says when there were too many tries', () => {
        mocks.preview = failed(429);
        renderPage();
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.join.tooMany'
        );
    });

    it('opens the class for a member', () => {
        mocks.authenticated = true;
        mocks.preview = done({ ...PREVIEW, classId: 'c1' });
        renderPage();
        expect(
            screen
                .getByRole('link', { name: 'classes.join.openClass' })
                .getAttribute('href')
        ).toBe('/classes/c1');
    });

    it('joins on click, then opens the class', async () => {
        mocks.authenticated = true;
        mocks.preview = done(PREVIEW);
        renderPage();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.join.submit' })
        );
        await waitFor(() =>
            expect(screen.getByTestId('where').textContent).toBe(
                '/classes/c1|null'
            )
        );
        expect(mocks.join).toHaveBeenCalledWith('ABCDEFGH');
    });

    it('joins once by itself after signing up from the join page', async () => {
        mocks.authenticated = true;
        mocks.preview = done(PREVIEW);
        renderPage({ joinClass: true });
        await waitFor(() =>
            expect(screen.getByTestId('where').textContent).toBe(
                '/classes/c1|null'
            )
        );
        expect(mocks.join).toHaveBeenCalledTimes(1);
    });

    it('does not join by itself without the flag from our own page', () => {
        mocks.authenticated = true;
        mocks.preview = done(PREVIEW);
        renderPage();
        expect(mocks.join).not.toHaveBeenCalled();
    });
});
