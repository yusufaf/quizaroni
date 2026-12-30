// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
    afterEach,
    beforeAll,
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
import AppRoutes from '../../AppRoutes';
import MobileBottomNav from './MobileBottomNav';
import NavBar from './NavBar';

// Both bars around the real routes, editor and query hooks; only the network
// is fake.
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
vi.mock('theme/useTheme', () => ({
    useTheme: () => ({ isDarkMode: false, toggleDarkMode: vi.fn(), muiTheme }),
}));
vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: true, signOut: vi.fn() }),
}));
vi.mock('hooks/useBrowserTitle', () => ({ default: () => undefined }));
vi.mock('hooks/useLogout', () => ({ useLogout: () => vi.fn() }));
vi.mock('hooks/useFileUpload', () => ({
    default: () => ({ uploadFile: vi.fn() }),
}));
vi.mock('state/api/teacherAPI', () => ({ useClassesEnabled: () => false }));
vi.mock('state/api/feedbackAPI', () => ({ useFeedbackEnabled: () => false }));
vi.mock('state/api/imagesAPI', () => ({ useImageSearchEnabled: () => false }));
vi.mock('state/api/usersAPI', () => ({ useGetUser: () => ({}) }));
vi.mock('views/Profile/ProfileDropdown', () => ({ default: () => null }));
vi.mock('views/Home/Home', () => ({ default: () => <p>home page</p> }));
vi.mock('views/ViewStudySet/ViewStudySet', () => ({
    default: () => <p>set page</p>,
}));
vi.mock('state/local/components/SyncStatusIndicator', () => ({
    SyncStatusIndicator: () => null,
}));
vi.mock('shared/components/StreakBadge/StreakBadge', () => ({
    default: () => null,
}));
vi.mock('components/ScrollToTopFab/ScrollToTopFab', () => ({
    default: () => null,
}));

const ID = '11111111-1111-4111-8111-111111111111';
const NEW_ID = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-10-01T12:00:00.000Z';
const STUDYSET = {
    cards: [{ ...EMPTY_CARD, cardUUID: ID, term: 'old', definition: 'def' }],
    categories: [],
    createdAt: NOW,
    description: '',
    favorited: false,
    labels: [],
    lastViewed: NOW,
    metadata: {
        backgroundColorVisible: true,
        customLabelTerminology: '',
        customTerminology: '',
        labelTerminology: '',
        publiclyViewable: false,
        terminology: '',
        textColorVisible: true,
    },
    revision: 1,
    studysetUUID: ID,
    title: 'Set',
    updatedAt: NOW,
    username: 'user',
    userUUID: ID,
};

const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
    const studyset = url.endsWith('/create-studyset')
        ? { ...STUDYSET, studysetUUID: NEW_ID }
        : STUDYSET;
    return Promise.resolve(
        new Response(JSON.stringify({ message: 'ok', studyset }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        })
    );
});
const creates = () =>
    fetchMock.mock.calls.filter(([url]) => url.endsWith('/create-studyset'));

let client: QueryClient;
const open = (path: string) => {
    client = new QueryClient({
        defaultOptions: { queries: { staleTime: 300_000, retryDelay: 0 } },
    });
    client.setQueryData(['studysets', ID], {
        message: 'ok',
        studyset: STUDYSET,
    });
    const router = createMemoryRouter(
        [
            {
                path: '*',
                element: (
                    <>
                        <NavBar />
                        <AppRoutes />
                        <MobileBottomNav />
                    </>
                ),
            },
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
    return router;
};

// The route loads the editor lazily; a cold import can outlast findBy's timeout.
beforeAll(() => import('views/Create/CreateSet'), 30_000);

const track = vi.fn();
beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('umami', { track });
});
afterEach(async () => {
    cleanup();
    client.clear();
    onlineManager.setOnline(true);
    await settleOfflineSetWrites();
    vi.unstubAllGlobals();
});

describe.each([
    ['top bar', 'nav.createStudySet'],
    ['bottom bar', 'nav.create'],
])('Create Study Set in the %s', (_bar, name) => {
    const clickCreate = () =>
        fireEvent.click(screen.getByRole('link', { name }));

    it('creates nothing when the user stays in the editor (#629)', async () => {
        const router = open(`/edit/${ID}`);
        fireEvent.change(
            await screen.findByPlaceholderText('create.enterTerm'),
            { target: { value: 'mine' } }
        );
        clickCreate();
        fireEvent.click(
            await screen.findByRole('button', { name: 'unsavedChanges.stay' })
        );

        expect(router.state.location.pathname).toBe(`/edit/${ID}`);
        expect(creates()).toHaveLength(0);
    });

    it('opens the editor offline and queues nothing (#669)', async () => {
        const router = open('/');
        await screen.findByText('home page');
        onlineManager.setOnline(false);
        clickCreate();
        clickCreate();
        await waitFor(() =>
            expect(router.state.location.pathname).toBe('/create')
        );
        await screen.findByPlaceholderText('create.enterTitle');

        await act(async () => onlineManager.setOnline(true));
        expect(creates()).toHaveLength(0);
    });

    it('creates and tracks one set on the first save', async () => {
        open('/');
        await screen.findByText('home page');
        clickCreate();
        fireEvent.change(
            await screen.findByPlaceholderText('create.enterTitle'),
            { target: { value: 'New' } }
        );
        expect(creates()).toHaveLength(0);
        fireEvent.click(
            screen.getAllByRole('button', { name: 'create.saveChanges' })[0]!
        );
        await screen.findByText('set page');

        expect(creates()).toHaveLength(1);
        expect(track.mock.calls).toEqual([
            ['set-created', { source: 'blank' }],
        ]);
    });
});
