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
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import {
    DEFAULT_USER_RESPONSE,
    INITIAL_CONFIRM_DIALOG_PROPS,
} from 'shared/constants';
import GlobalConfirmDialog from 'shared/components/GlobalConfirmDialog/GlobalConfirmDialog';
import { createLightTheme } from 'shared/theme/themes';
import { useGlobalStore } from 'state/stores/global';
import i18n from 'i18n';
import Home from './Home';

const muiTheme = createLightTheme();
const OWNER = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-10-01T12:00:00.000Z';

// It reads the session, which this test doesn't provide.
vi.mock('./DueAssignments', () => ({ default: () => null }));
vi.mock('./DriveBackupBanner', () => ({ default: () => null }));

vi.mock('theme/useTheme', () => ({
    useTheme: () => ({ muiTheme }),
}));

const makeSet = (n: number, title: string, labels: string[]) => ({
    cards: [],
    categories: [],
    createdAt: NOW,
    description: '',
    favorited: false,
    labels,
    lastViewed: NOW,
    metadata: {
        backgroundColorVisible: false,
        cardCountVisible: true,
        contentOnly: false,
        customLabelTerminology: '',
        customTerminology: '',
        labelTerminology: 'Card',
        notesDrawerInitial: 'open',
        notesDrawerPosition: 'right',
        publiclyViewable: false,
        terminology: 'Term/Definition',
        textColorVisible: false,
    },
    studysetUUID: `11111111-1111-4111-8111-11111111111${n}`,
    title,
    username: 'owner',
    userUUID: OWNER,
});

let studysets: ReturnType<typeof makeSet>[] = [];
let libraryStatusCode = 200;

const json = (status: number, body: unknown) =>
    Promise.resolve(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        })
    );

const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/users/get-user')) {
        return json(200, {
            ...DEFAULT_USER_RESPONSE,
            user: { ...DEFAULT_USER_RESPONSE.user, labels: ['Biology', 'Empty'] },
        });
    }
    if (url.endsWith('/studysets/get-all-studysets')) {
        return libraryStatusCode === 200
            ? json(200, { studysets })
            : json(libraryStatusCode, { message: 'nope' });
    }
    if (url.endsWith('/studysets/delete-studyset')) {
        const { studysetUUID } = JSON.parse(String(init?.body));
        studysets = studysets.filter((s) => s.studysetUUID !== studysetUUID);
        return json(200, { message: 'ok' });
    }
    return json(200, { message: 'ok' });
});

const renderHome = (path = '/') => {
    const router = createMemoryRouter(
        [
            {
                path: '/',
                element: (
                    <>
                        <Home />
                        <GlobalConfirmDialog />
                    </>
                ),
            },
            { path: '*', element: null },
        ],
        { initialEntries: [path] }
    );
    render(
        <ThemeProvider theme={muiTheme}>
            <QueryClientProvider
                client={
                    new QueryClient({
                        defaultOptions: { queries: { retry: false } },
                    })
                }
            >
                <RouterProvider router={router} />
            </QueryClientProvider>
        </ThemeProvider>
    );
    return router;
};

const folders = async () =>
    within(await screen.findByRole('list', { name: 'Folders' }))
        .getAllByRole('link')
        .map((link) => link.textContent);
const folder = (name: RegExp) => screen.findByRole('link', { name });
const crumbs = () => screen.findByRole('navigation', { name: 'Folders' });
const search = (value: string) =>
    fireEvent.change(screen.getByLabelText('Search study sets'), {
        target: { value },
    });
const searchValue = () =>
    (screen.getByLabelText('Search study sets') as HTMLInputElement).value;

describe('Home folder view', () => {
    beforeAll(async () => {
        await i18n.changeLanguage('en');
    });

    beforeEach(() => {
        studysets = [
            makeSet(1, 'Cell division', ['Biology', 'Exam']),
            makeSet(2, 'Osmosis', ['Biology']),
            makeSet(3, 'Loose cards', []),
        ];
        libraryStatusCode = 200;
        localStorage.setItem('homeView', 'folders');
        fetchMock.mockClear();
        vi.stubGlobal('fetch', fetchMock);
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        useGlobalStore.setState({
            confirmDialogProps: INITIAL_CONFIRM_DIALOG_PROPS,
        });
        localStorage.clear();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('lists a folder per label, then the unlabeled sets', async () => {
        renderHome();
        await folder(/^Unlabeled/);
        await waitFor(async () =>
            expect(await folders()).toEqual([
                'Biology2 study sets',
                'Empty0 study sets',
                'Exam1 study set',
                'Unlabeled1 study set',
            ])
        );
    });

    it('leaves out Unlabeled when every set has a label', async () => {
        studysets = studysets.slice(0, 2);
        renderHome();
        await folder(/^Biology/);
        expect(screen.queryByRole('link', { name: /^Unlabeled/ })).toBeNull();
    });

    it('opens a folder and goes back to the list', async () => {
        const router = renderHome();
        fireEvent.click(await folder(/^Biology/));

        expect(await screen.findByText('Osmosis')).toBeTruthy();
        expect(screen.getByText('Cell division')).toBeTruthy();
        expect(screen.queryByText('Loose cards')).toBeNull();
        expect(router.state.location.search).toBe('?label=Biology');
        const current = within(await crumbs()).getByText('Biology');
        expect(current.getAttribute('aria-current')).toBe('page');
        await waitFor(() => expect(document.activeElement).toBe(current));

        fireEvent.click(screen.getByRole('link', { name: 'All folders' }));
        const tile = await folder(/^Biology/);
        expect(router.state.location.search).toBe('');
        await waitFor(() => expect(document.activeElement).toBe(tile));
    });

    it('goes back with the browser', async () => {
        const router = renderHome();
        fireEvent.click(await folder(/^Exam/));
        await crumbs();
        await act(() => router.navigate(-1));
        expect(await folder(/^Exam/)).toBeTruthy();
    });

    it('leaves focus alone when a folder is the first page', async () => {
        renderHome('/?label=Biology');
        await screen.findByText('Osmosis');
        expect(document.activeElement).toBe(document.body);
    });

    it('opens the unlabeled sets', async () => {
        renderHome();
        fireEvent.click(await folder(/^Unlabeled/));
        expect(await screen.findByText('Loose cards')).toBeTruthy();
        expect(screen.queryByText('Osmosis')).toBeNull();
    });

    it.each(['/?label=Nope', '/?label=', '/?label=Empty', '/?unlabeled=1'])(
        'says when there is nothing in %s',
        async (path) => {
            studysets = studysets.slice(0, 2);
            renderHome(path);
            expect(
                await screen.findByText('No study sets in this folder')
            ).toBeTruthy();
            expect(
                screen.getByRole('link', { name: 'All folders' })
            ).toBeTruthy();
        }
    );

    it('shows a linked folder over the saved view, without saving', async () => {
        localStorage.setItem('homeView', 'table');
        renderHome('/?label=Biology');
        await screen.findByText('Osmosis');
        expect(screen.queryByRole('grid')).toBeNull();

        fireEvent.click(screen.getByRole('link', { name: 'All folders' }));
        expect(await folder(/^Biology/)).toBeTruthy();
        expect(localStorage.getItem('homeView')).toBe('table');
    });

    it('closes the folder when another view is picked', async () => {
        const router = renderHome('/?label=Biology');
        await screen.findByText('Osmosis');
        fireEvent.click(screen.getByTitle('Grid View'));

        expect(await screen.findByText('Loose cards')).toBeTruthy();
        expect(router.state.location.search).toBe('');
        expect(localStorage.getItem('homeView')).toBe('grid');

        await act(() => router.navigate(-1));
        expect(await crumbs()).toBeTruthy();
        expect(screen.queryByText('Loose cards')).toBeNull();
    });

    it('finds folders by name and sets by title, each once', async () => {
        renderHome();
        await folder(/^Biology/);

        search('bio');
        await waitFor(async () =>
            expect(await folders()).toEqual(['Biology2 study sets'])
        );
        expect(screen.queryByText('No results found')).toBeNull();

        search('cell');
        expect(await screen.findAllByText('Cell division')).toHaveLength(1);
        expect(screen.queryByRole('list', { name: 'Folders' })).toBeNull();

        search('loose');
        expect(await screen.findByText('Loose cards')).toBeTruthy();

        search('zzz');
        expect(await screen.findByText('No results found')).toBeTruthy();
    });

    it('clears the search when a folder opens or closes', async () => {
        renderHome();
        await folder(/^Biology/);
        search('bio');
        fireEvent.click(await folder(/^Biology/));

        expect(await screen.findByText('Osmosis')).toBeTruthy();
        expect(searchValue()).toBe('');

        search('osm');
        await waitFor(() =>
            expect(screen.queryByText('Cell division')).toBeNull()
        );
        search('loose');
        expect(await screen.findByText('No results found')).toBeTruthy();

        fireEvent.click(screen.getByRole('link', { name: 'All folders' }));
        await folder(/^Exam/);
        expect(searchValue()).toBe('');
    });

    it('keeps the search when switching from a folder to another view', async () => {
        renderHome('/?label=Biology');
        await screen.findByText('Osmosis');
        search('osm');
        fireEvent.click(screen.getByTitle('Grid View'));

        await waitFor(() =>
            expect(
                screen.queryByRole('link', { name: 'All folders' })
            ).toBeNull()
        );
        expect(searchValue()).toBe('osm');
        expect(screen.queryByText('Loose cards')).toBeNull();
    });

    it('offers sorting only when there are sets to sort', async () => {
        renderHome();
        await folder(/^Biology/);
        expect(screen.queryByLabelText('Sort by')).toBeNull();
        search('cell');
        expect(await screen.findByLabelText('Sort by')).toBeTruthy();
        search('');
        fireEvent.click(await folder(/^Biology/));
        expect(await screen.findByLabelText('Sort by')).toBeTruthy();
    });

    it('keeps the folder open after deleting a set in it', async () => {
        const router = renderHome('/?label=Biology');
        await screen.findByText('Osmosis');
        fireEvent.click(
            screen.getAllByRole('button', { name: 'More actions' })[0]!
        );
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

        await waitFor(() => expect(studysets).toHaveLength(2));
        expect(router.state.location.search).toBe('?label=Biology');
        expect(await crumbs()).toBeTruthy();
    });

    it('says when the library fails to load, and retries', async () => {
        libraryStatusCode = 500;
        renderHome();
        const alert = await screen.findByRole('alert');
        libraryStatusCode = 200;
        fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
        expect(await folder(/^Biology/)).toBeTruthy();
    });
});
