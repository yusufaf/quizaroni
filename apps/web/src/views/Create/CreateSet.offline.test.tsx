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
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import {
    onlineManager,
    QueryClient,
    QueryClientProvider,
} from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { EMPTY_CARD } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import { settleOfflineSetWrites } from 'state/api/studysetsAPI';
import CreateSet from './CreateSet';

// The editor with its real query hooks and router; only the network is fake.
const muiTheme = createLightTheme();
vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
const toastMock = vi.hoisted(() => ({
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));
vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme }) }));
vi.mock('hooks/useBrowserTitle', () => ({ default: () => undefined }));
vi.mock('hooks/useFileUpload', () => ({
    default: () => ({ uploadFile: vi.fn() }),
}));
vi.mock('state/api/imagesAPI', () => ({ useImageSearchEnabled: () => false }));
vi.mock('state/api/usersAPI', () => ({ useGetUser: () => ({}) }));
vi.mock('components/ScrollToTopFab/ScrollToTopFab', () => ({
    default: () => null,
}));

const ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-10-01T12:00:00.000Z';
const setWith = (term: string, revision: number) => ({
    cards: [{ ...EMPTY_CARD, cardUUID: 'card-a', term, definition: 'def' }],
    categories: [],
    createdAt: NOW,
    description: '',
    favorited: false,
    labels: [],
    lastViewed: NOW,
    metadata: {},
    revision,
    studysetUUID: ID,
    title: 'Set',
    updatedAt: NOW,
});

const json = (body: unknown, status = 200) =>
    Promise.resolve(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        })
    );
const unreachable = () => Promise.reject(new TypeError('Failed to fetch'));

let respond: (path: string) => Promise<Response>;
const fetchMock = vi.fn((url: string, _init?: RequestInit) => respond(url));
const requests = (name: string) =>
    fetchMock.mock.calls.filter(([url]) => url.endsWith(`/${name}`));

let client: QueryClient;
const open = (
    path: string,
    cached?: { term: string; stale: boolean; pausedRead?: boolean }
) => {
    client = new QueryClient({
        defaultOptions: { queries: { staleTime: 300_000, retryDelay: 0 } },
    });
    if (cached) {
        client.setQueryData(
            ['studysets', ID],
            { message: 'ok', studyset: setWith(cached.term, 1) },
            { updatedAt: cached.stale ? 1 : Date.now() }
        );
    }
    if (cached?.pausedRead) {
        // Another component's read, with the default networkMode.
        onlineManager.setOnline(false);
        void client
            .fetchQuery({
                queryKey: ['studysets', ID],
                queryFn: () => fetch('/other/get-studyset'),
            })
            .catch(() => {});
    }
    const router = createMemoryRouter(
        [
            { path: '/create', element: <CreateSet /> },
            { path: '/edit/:id', element: <CreateSet /> },
            { path: '/view/:id', element: <p>set page</p> },
        ],
        { initialEntries: [path] }
    );
    render(
        <QueryClientProvider client={client}>
            <ThemeProvider theme={muiTheme}>
                <RouterProvider router={router} />
            </ThemeProvider>
        </QueryClientProvider>
    );
};

const termInput = () =>
    screen.getByPlaceholderText('create.enterTerm') as HTMLTextAreaElement;
const typeTerm = (value: string) =>
    fireEvent.change(termInput(), { target: { value } });
// The header has a save button too.
const save = () =>
    fireEvent.click(
        screen.getAllByRole('button', { name: 'create.saveChanges' })[0]!
    );
const queuedSaves = () =>
    client
        .getMutationCache()
        .getAll()
        .filter((mutation) => mutation.state.status === 'pending');
const goOffline = () => {
    onlineManager.setOnline(false);
    respond = unreachable;
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    respond = unreachable;
});
afterEach(async () => {
    cleanup();
    client.clear();
    onlineManager.setOnline(true);
    await settleOfflineSetWrites();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('CreateSet without a connection (#667)', () => {
    it('reports a save made offline and sends one update after reconnecting', async () => {
        open(`/edit/${ID}`, { term: 'old', stale: false });
        goOffline();
        typeTerm('mine');
        save();
        await waitFor(() =>
            expect(toastMock.error).toHaveBeenCalledWith(
                'create.saveFailed',
                expect.anything()
            )
        );
        expect(termInput().value).toBe('mine');
        await waitFor(() => expect(queuedSaves()).toHaveLength(0));

        fetchMock.mockClear();
        respond = () => json({ message: 'ok', studyset: setWith('mine', 2) });
        await act(async () => onlineManager.setOnline(true));
        expect(requests('update-studyset')).toHaveLength(0);

        save();
        await screen.findByText('set page');
        expect(requests('update-studyset')).toHaveLength(1);
    });

    it('does the same for the first save at /create', async () => {
        open('/create');
        goOffline();
        fireEvent.change(screen.getByPlaceholderText('create.enterTitle'), {
            target: { value: 'New' },
        });
        typeTerm('mine');
        save();
        await waitFor(() =>
            expect(toastMock.error).toHaveBeenCalledWith(
                'create.saveFailed',
                expect.anything()
            )
        );
        expect(termInput().value).toBe('mine');
        await waitFor(() => expect(queuedSaves()).toHaveLength(0));

        fetchMock.mockClear();
        respond = () => json({ message: 'ok', studyset: setWith('mine', 1) });
        await act(async () => onlineManager.setOnline(true));
        expect(requests('create-studyset')).toHaveLength(0);

        save();
        await screen.findByText('set page');
        expect(requests('create-studyset')).toHaveLength(1);
    });
});
