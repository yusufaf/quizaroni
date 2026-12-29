// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ShortcutProvider } from 'shared/keyboard/ShortcutRegistry';
import { LOCAL_DATA_OWNER_KEY } from 'state/local/owner';
import { useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';
import GuestStudyMode from './GuestStudyMode';

const SET = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const MODES = ['flashcards', 'multiple-choice', 'matching', 'type-write'];

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('shared/utilities/confetti', () => ({ fireConfetti: vi.fn() }));

const json = (status: number, body: unknown) =>
    Promise.resolve(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        })
    );

const publicSet = (cards = ['a', 'b', 'c', 'd']) => ({
    studyset: {
        title: 'Cells',
        description: '',
        username: 'turtles',
        subject: null,
        publishedAt: null,
        updatedAt: '2026-10-01T12:00:00.000Z',
        cards: cards.map((term) => ({
            term,
            definition: `${term} def`,
            files: [],
        })),
    },
});

let publicResponse: () => Promise<Response>;
const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/public/studyset/')) return publicResponse();
    if (url.endsWith('/auth/providers')) {
        return json(200, {
            providers: [],
            registrationOpen: true,
            ageCheck: 'off',
        });
    }
    return json(401, { message: 'Unauthorized' });
});
const requested = () => fetchMock.mock.calls.map(([url]) => String(url));

const Elsewhere = () => {
    const { pathname, state } = useLocation();
    return <p>{`at:${pathname} from:${state?.from ?? ''}`}</p>;
};

let queryClient: QueryClient;
const open = (path: string) => {
    queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return render(
        <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={[path]}>
                <ShortcutProvider>
                    <Routes>
                        <Route
                            path="/study/:studysetId/:mode"
                            element={<GuestStudyMode />}
                        />
                        <Route path="*" element={<Elsewhere />} />
                    </Routes>
                </ShortcutProvider>
            </MemoryRouter>
        </QueryClientProvider>
    );
};
const session = () => useStudySessionStore.getState().activeSession;

beforeEach(() => {
    localStorage.clear();
    useStudySessionStore.setState({ activeSession: null });
    useStudySettingsStore.setState({ byMode: {} });
    publicResponse = () => json(200, publicSet());
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('GuestStudyMode', () => {
    it.each(MODES)(
        '%s: studies a public set, asking for no account',
        async (mode) => {
            open(`/study/${SET}/${mode}`);
            await waitFor(() => expect(session()).not.toBeNull());
            expect(session()).toMatchObject({
                guest: true,
                studysetUUID: SET,
                mode,
            });
            await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
            expect(
                requested().filter(
                    (url) =>
                        !url.includes('/public/studyset/') &&
                        !url.endsWith('/auth/providers')
                )
            ).toEqual([]);
        }
    );

    it.each([
        `/study/${SET}/review`,
        `/study/${SET}/flashcards?cards=starred`,
        `/study/${SET}/flashcards?category=verbs`,
    ])('%s goes to login and comes back', async (path) => {
        open(path);
        await screen.findByText(`at:/login from:${path}`);
        expect(requested()).toEqual([]);
    });

    it('a private or missing set goes to login', async () => {
        publicResponse = () => json(404, { message: 'Not found' });
        open(`/study/${SET}/matching`);
        await screen.findByText(`at:/login from:/study/${SET}/matching`);
    });

    it('any other failure says so', async () => {
        publicResponse = () => json(500, { message: 'boom' });
        open(`/study/${SET}/matching`);
        await screen.findByRole('heading', {
            name: 'unavailable.failed.title',
        });
    });

    it('offline says so too', async () => {
        publicResponse = () => Promise.reject(new TypeError('Failed to fetch'));
        open(`/study/${SET}/matching`);
        await screen.findByRole('heading', {
            name: 'unavailable.failed.title',
        });
    });

    it('an empty set and an unknown mode go to the set', async () => {
        publicResponse = () => json(200, publicSet([]));
        open(`/study/${SET}/flashcards`);
        await screen.findByText(`at:/view/${SET} from:`);
        cleanup();
        open(`/study/${SET}/nope`);
        await screen.findByText(`at:/view/${SET} from:`);
    });

    it('a failed refetch leaves the session alone', async () => {
        open(`/study/${SET}/flashcards`);
        await waitFor(() => expect(session()).not.toBeNull());
        const before = session()!.sessionId;
        publicResponse = () => json(404, { message: 'Not found' });
        await act(() => queryClient.invalidateQueries());
        expect(screen.queryByText(/^at:/)).toBeNull();
        expect(session()?.sessionId).toBe(before);
    });

    it('someone whose session ran out signs in first', async () => {
        localStorage.setItem(LOCAL_DATA_OWNER_KEY, 'owner');
        open(`/study/${SET}/flashcards`);
        await screen.findByText(`at:/login from:/study/${SET}/flashcards`);
    });

    it('someone who signed out can study', async () => {
        localStorage.setItem(LOCAL_DATA_OWNER_KEY, 'owner:signed-out');
        open(`/study/${SET}/flashcards`);
        await waitFor(() => expect(session()?.guest).toBe(true));
    });
});
