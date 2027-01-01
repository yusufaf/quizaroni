// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import {
    focusManager,
    QueryClient,
    QueryClientProvider,
} from '@tanstack/react-query';
import type { DndContextProps, DragEndEvent } from '@dnd-kit/core';
import { DEFAULT_USER_RESPONSE, EMPTY_CARD } from 'shared/constants';
import { settleOfflineSetWrites } from 'state/api/studysetsAPI';
import { getDatabase, resetDatabase } from 'state/local/db';
import { classSetRepository } from 'state/local/repositories/ClassSetRepository';
import { offlineSetRepository } from 'state/local/repositories/OfflineSetRepository';
import { useGlobalStore } from 'state/stores/global';
import ViewStudySet from './ViewStudySet';

const muiTheme = createTheme();

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const OWNER = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-10-01T12:00:00.000Z';
const VIEWER = 'viewer-id';
const TEACHER = '44444444-4444-4444-8444-444444444444';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: VIEWER }, isAuthenticated: true }),
}));

// The Save button on the fallback reads auth itself (#140).
let authenticated = false;
vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: authenticated, signOut: vi.fn() }),
}));

const toastMock = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', async (importOriginal) => ({
    ...(await importOriginal<typeof import('react-toastify')>()),
    toast: toastMock,
}));

let routeId = ID1;
let routeState: unknown = null;
// Mocked like the other component tests until #102 moves them to MemoryRouter.
const navigateMock = vi.hoisted(() => vi.fn());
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
        useNavigate: () => navigateMock,
        useParams: () => ({ id: routeId }),
        useLocation: () => ({
            pathname: `/view/${routeId}`,
            state: routeState,
        }),
        Link: FakeLink,
        NavLink: FakeLink,
    };
});

vi.mock('theme/useTheme', () => ({
    useTheme: () => ({ muiTheme }),
}));

// jsdom can't drag, so a test calls the page's handler itself.
const dnd = vi.hoisted(() => ({
    drop: undefined as ((event: DragEndEvent) => void) | undefined,
}));
vi.mock('@dnd-kit/core', async (importOriginal) => {
    const original = await importOriginal<typeof import('@dnd-kit/core')>();
    return {
        ...original,
        DndContext: (props: DndContextProps) => {
            dnd.drop = props.onDragEnd;
            return <original.DndContext {...props} />;
        },
    };
});

vi.mock('./DownloadSetModal/DownloadSetModal', () => ({ default: () => null }));
vi.mock('./ManageCategoriesDialog/ManageCategoriesDialog', () => ({
    default: () => null,
}));
vi.mock('./NotificationsDialog/NotificationsDialog', () => ({
    default: () => null,
}));
vi.mock('./PrintDialog/PrintDialog', () => ({ default: () => null }));
vi.mock('./StudysetActions/StudysetActions', () => ({ default: () => null }));
vi.mock('./StudysetSettings/StudysetSettings', () => ({ default: () => null }));
vi.mock('./ViewStudySetCard', () => ({
    default: ({ card, index }: { card: typeof EMPTY_CARD; index: number }) => (
        <div data-testid="list-card" data-number={index + 1}>{card.term}</div>
    ),
}));
vi.mock('./ViewStudySetCardGrid', () => ({
    default: ({ card }: { card: typeof EMPTY_CARD }) => <div data-testid="grid-card">{card.term}</div>,
}));
let showRealFilters = false;
vi.mock('./ViewStudysetFilters/ViewStudysetFilters', async (importOriginal) => {
    const { default: Filters } =
        await importOriginal<typeof import('./ViewStudysetFilters/ViewStudysetFilters')>();
    return {
        default: (props: React.ComponentProps<typeof Filters>) => {
            const { viewMode, setViewMode } = props;
            return showRealFilters ? <Filters {...props} /> : (
                <>
                    <span data-testid="view-mode">{viewMode}</span>
                    <button title="viewStudySet.listView" onClick={() => setViewMode('list')} />
                    <button title="viewStudySet.gridView" onClick={() => setViewMode('grid')} />
                </>
            );
        },
    };
});
// The class page's.
vi.mock('./StudyModesGrid/StudyModesGrid', () => ({ default: () => null }));
vi.mock('./StudyPanel/StudyPanel', () => ({ default: () => <h2>study panel</h2> }));
vi.mock('./NotesDrawer/NotesDrawer', () => ({ default: () => <span>notes drawer</span> }));
vi.mock('./AIChatPanel/AIChatPanel', () => ({ default: () => null }));
vi.mock('hooks/useFooterOverlap', () => ({ default: () => {} }));
vi.mock('components/ScrollToTopFab/ScrollToTopFab', () => ({
    default: () => null,
}));

const ownedSet = (
    studysetUUID: string,
    overrides: Record<string, unknown> = {}
) => ({
    cards: [],
    categories: [],
    createdAt: NOW,
    description: '',
    favorited: false,
    labels: [],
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
    studysetUUID,
    title: 'Owned set',
    username: 'owner',
    userUUID: OWNER,
    ...overrides,
});

const json = (status: number, body: unknown) =>
    Promise.resolve(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        })
    );

type GetStudysetHandler = (requestedId: string) => Promise<Response>;
let getStudyset: GetStudysetHandler;
let librarySets: unknown[] = [];
type PublicHandler = () => Promise<Response>;
let getPublicStudyset: PublicHandler;
type UpdateHandler = (requestedId: string) => Promise<Response>;
let updateStudyset: UpdateHandler;
let aiEnabled = false;
let teacherStatus: () => Promise<Response>;
let classStudyset: (requestedId: string) => Promise<Response>;

const publicSet = () => ({
    title: "Someone else's set",
    description: '',
    username: 'other',
    subject: null,
    publishedAt: null,
    updatedAt: NOW,
    cards: [{ term: 'Term', definition: 'Definition', files: [] }],
});

const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/users/get-user')) {
        return json(200, DEFAULT_USER_RESPONSE);
    }
    if (url.endsWith('/studysets/get-all-studysets')) {
        return json(200, { studysets: librarySets });
    }
    if (url.endsWith('/studysets/get-studyset')) {
        const { studysetUUID } = JSON.parse(String(init?.body ?? '{}'));
        return getStudyset(studysetUUID);
    }
    if (url.endsWith('/studysets/update-studyset')) {
        const { studysetUUID } = JSON.parse(String(init?.body ?? '{}'));
        return updateStudyset(studysetUUID);
    }
    if (url.endsWith('/studysets/copy-public-studyset')) {
        return json(200, {
            message: 'Successfully saved study set',
            studyset: {},
        });
    }
    if (url.includes('/public/studyset/')) {
        return getPublicStudyset();
    }
    if (url.endsWith('/ai/status')) {
        return json(200, { enabled: aiEnabled });
    }
    if (url.endsWith('/teacher/status')) {
        return teacherStatus();
    }
    if (url.includes('/classes/studysets/')) {
        return classStudyset(url.split('/').pop() ?? '');
    }
    return json(404, { message: 'not found' });
});

const callsTo = (suffix: string) =>
    fetchMock.mock.calls.filter(([input]) => String(input).endsWith(suffix));
const updateCalls = () => callsTo('/studysets/update-studyset');
const updateBody = (index: number) =>
    JSON.parse(String(updateCalls()[index]?.[1]?.body));
const publicCalls = () =>
    fetchMock.mock.calls.filter(([input]) =>
        String(input).includes('/public/studyset/')
    );

// staleTime mirrors state/queryClient.ts so cached data behaves as in the app.
// useGetStudyset sets its own retry, which beats retry: false here, so
// retryDelay: 0 keeps its retries fast.
const renderView = (seed?: (qc: QueryClient) => void) => {
    const qc = new QueryClient({
        defaultOptions: {
            queries: { retry: false, retryDelay: 0, staleTime: 1000 * 60 * 5 },
        },
    });
    seed?.(qc);
    const tree = () => (
        <ThemeProvider theme={muiTheme}>
            <QueryClientProvider client={qc}>
                <ViewStudySet />
            </QueryClientProvider>
        </ThemeProvider>
    );
    const result = render(tree());
    return { qc, unmount: result.unmount, container: result.container, rerender: () => result.rerender(tree()) };
};

beforeEach(() => {
    routeId = ID1;
    librarySets = [];
    navigateMock.mockClear();
    routeState = null;
    aiEnabled = false;
    teacherStatus = () => json(200, { enabled: false });
    classStudyset = () => json(404, { message: 'Not found' });
    authenticated = false;
    toastMock.success.mockClear();
    toastMock.error.mockClear();
    getPublicStudyset = () => json(404, { message: 'not found' });
    // The save's response replaces the cached set, so echo what get-studyset served.
    updateStudyset = async (id) => {
        const { studyset } = await (await getStudyset(id)).json();
        return json(200, { message: 'ok', studyset });
    };
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
    focusManager.setFocused(undefined);
    useGlobalStore.getState().setLabelsDialogProps({ open: false });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    // Every 404 drops the set's device copy, in the background.
    await settleOfflineSetWrites();
    await resetDatabase();
});

describe('ViewStudySet lastViewed', () => {
    it('does not call update-studyset when get-studyset fails with a server error', async () => {
        getStudyset = () => json(500, { message: 'boom' });
        const { qc, container } = renderView();

        await waitFor(() =>
            expect(callsTo('/studysets/get-studyset').length).toBeGreaterThan(0)
        );
        await waitFor(() =>
            expect(container.querySelector('.MuiSkeleton-root')).toBeNull()
        );
        expect(qc.getMutationCache().getAll()).toHaveLength(0);
        expect(updateCalls()).toHaveLength(0);
    });

    it('does not call update-studyset when get-studyset returns a stub without that id', async () => {
        getStudyset = () =>
            json(200, {
                studyset: { lastViewed: NOW, updatedAt: NOW, updatedBy: OWNER },
            });
        const { qc, container } = renderView();

        await waitFor(() =>
            expect(callsTo('/studysets/get-studyset').length).toBeGreaterThan(0)
        );
        await waitFor(() =>
            expect(container.querySelector('.MuiSkeleton-root')).toBeNull()
        );
        expect(qc.getMutationCache().getAll()).toHaveLength(0);
        expect(updateCalls()).toHaveLength(0);
    });

    // Regression guard for the happy path: green before and after the fix.
    it('records lastViewed once without refetching the set or the library', async () => {
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        const { qc } = renderView((c) =>
            c.setQueryData(['studysets'], { studysets: [ownedSet(ID1)] })
        );

        await waitFor(() => expect(updateCalls()).toHaveLength(1));
        expect(updateBody(0)).toEqual({
            studysetUUID: ID1,
            updates: { lastViewed: expect.any(String) },
        });
        await waitFor(() =>
            expect(qc.getMutationCache().getAll()[0]?.state.status).toBe(
                'success'
            )
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(callsTo('/studysets/get-studyset')).toHaveLength(1);
        expect(callsTo('/studysets/get-all-studysets')).toHaveLength(0);
        expect(updateCalls()).toHaveLength(1);
    });

    // #218: lastViewed is a background write the user didn't ask for.
    it('does not toast when recording lastViewed fails', async () => {
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        updateStudyset = () => json(500, { message: 'boom' });
        const { qc } = renderView();

        await waitFor(() => expect(updateCalls()).toHaveLength(1));
        await waitFor(() =>
            expect(qc.getMutationCache().getAll()[0]?.state.status).toBe(
                'error'
            )
        );
        expect(toastMock.error).not.toHaveBeenCalled();
    });

    it('does not trust a cached copy of a set that has since been deleted', async () => {
        getStudyset = () => json(404, { message: 'not found' });
        const { qc } = renderView((client) =>
            client.setQueryData(['studysets', ID1], { studyset: ownedSet(ID1) })
        );

        await waitFor(() =>
            expect(qc.getQueryState(['studysets', ID1])?.status).toBe('error')
        );
        await screen.findByText('publicView.unavailableTitle');
        expect(publicCalls()).toHaveLength(1);
        expect(screen.queryByText('viewStudySet.backToStudySets')).toBeNull();
        expect(qc.getMutationCache().getAll()).toHaveLength(0);
        expect(updateCalls()).toHaveLength(0);
    });

    it('does not record lastViewed from a cached copy when the refetch fails with a server error', async () => {
        getStudyset = () => json(500, { message: 'boom' });
        const { qc } = renderView((client) =>
            client.setQueryData(['studysets', ID1], { studyset: ownedSet(ID1) })
        );

        await waitFor(() =>
            expect(qc.getQueryState(['studysets', ID1])?.status).toBe('error')
        );
        expect(qc.getMutationCache().getAll()).toHaveLength(0);
        expect(updateCalls()).toHaveLength(0);
    });

    it('records lastViewed after refetching a fresh cached set', async () => {
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        renderView((client) =>
            client.setQueryData(['studysets', ID1], { studyset: ownedSet(ID1) })
        );

        await waitFor(() => expect(updateCalls()).toHaveLength(1));
        expect(updateBody(0)).toEqual({
            studysetUUID: ID1,
            updates: { lastViewed: expect.any(String) },
        });
        expect(callsTo('/studysets/get-studyset').length).toBeGreaterThan(0);
    });

    it('records lastViewed again when the route switches to another owned set', async () => {
        getStudyset = (requestedId) => json(200, { studyset: ownedSet(requestedId) });
        const { rerender } = renderView();

        await waitFor(() => expect(updateCalls()).toHaveLength(1));
        routeId = ID2;
        rerender();

        await waitFor(() => expect(updateCalls()).toHaveLength(2));
        expect(updateBody(1)).toMatchObject({ studysetUUID: ID2 });
    });
});

it('saves a drag with the revision it was built from (#610)', async () => {
    const cards = [ID1, ID2].map((cardUUID) => ({ ...EMPTY_CARD, cardUUID }));
    getStudyset = () =>
        json(200, { studyset: ownedSet(ID1, { cards, revision: 4 }) });
    renderView();
    await waitFor(() => expect(updateCalls()).toHaveLength(1));

    act(() =>
        dnd.drop?.({
            active: { id: ID1 },
            over: { id: ID2 },
        } as unknown as DragEndEvent)
    );
    await waitFor(() => expect(updateCalls()).toHaveLength(2));
    const body = updateBody(1);
    expect(
        body.updates.cards.map((c: { cardUUID: string }) => c.cardUUID)
    ).toEqual([ID2, ID1]);
    expect(body.baseRevision).toBe(4);
});

describe('ViewStudySet for a set outside your library', () => {
    it("shows another user's public set read-only, with no writes and no sign-up CTA", async () => {
        getStudyset = () => json(404, { message: 'not found' });
        getPublicStudyset = () => json(200, { studyset: publicSet() });
        const { qc } = renderView();

        await screen.findByText("Someone else's set");

        expect(screen.queryByText('publicView.ctaButton')).toBeNull();
        expect(screen.queryByText('viewStudySet.backToStudySets')).toBeNull();
        expect(callsTo('/studysets/get-studyset')).toHaveLength(1);
        expect(updateCalls()).toHaveLength(0);
        expect(qc.getMutationCache().getAll()).toHaveLength(0);
    });

    it.each([
        ['opens your own set', 'ab'.repeat(16), true],
        ["stays on the page for someone else's", 'cd'.repeat(16), false],
    ])('a share link: %s', async (_name, shareToken, redirects) => {
        authenticated = true;
        routeId = 'ab'.repeat(16);
        librarySets = [ownedSet(ID1, { shareToken })];
        getStudyset = () => json(404, { message: 'not found' });
        getPublicStudyset = () => json(200, { studyset: publicSet() });
        renderView();

        if (redirects) {
            await waitFor(() =>
                expect(navigateMock).toHaveBeenCalledWith(`/view/${ID1}`, {
                    replace: true,
                })
            );
            expect(
                screen.queryByRole('button', { name: 'save.action' })
            ).toBeNull();
        } else {
            await screen.findByRole('button', { name: 'save.action' });
            expect(navigateMock).not.toHaveBeenCalled();
        }
    });

    // A prefix invalidation of ['studysets'] refetched the 404'd set, which
    // dropped the view out of this fallback and remounted the button.
    it("keeps the Saved state after saving someone else's set", async () => {
        authenticated = true;
        getStudyset = () => json(404, { message: 'not found' });
        getPublicStudyset = () => json(200, { studyset: publicSet() });
        renderView();

        fireEvent.click(
            await screen.findByRole('button', { name: 'save.action' })
        );
        const getsBefore = callsTo('/studysets/get-studyset').length;

        await screen.findByRole('button', { name: 'save.saved' });
        await waitFor(() =>
            expect(toastMock.success).toHaveBeenCalledWith('save.success', {
                position: 'bottom-left',
            })
        );
        expect(callsTo('/studysets/copy-public-studyset')).toHaveLength(1);
        expect(callsTo('/studysets/get-studyset')).toHaveLength(getsBefore);
        expect(screen.getByRole('button', { name: 'save.saved' })).toBeTruthy();
    });

    // A refetch on window focus cleared the 404, which unmounted the fallback
    // and the open dialog with it.
    it('keeps a half-written report when the window regains focus', async () => {
        authenticated = true;
        getStudyset = () => json(404, { message: 'not found' });
        getPublicStudyset = () => json(200, { studyset: publicSet() });
        renderView();

        fireEvent.click(
            await screen.findByRole('button', { name: 'report.action' })
        );
        fireEvent.change(await screen.findByLabelText('report.detailsLabel'), {
            target: { value: 'My words' },
        });
        const getsBefore = callsTo('/studysets/get-studyset').length;
        // Still loading, as on a real network; an instant 404 hides the reset.
        getStudyset = () => new Promise<Response>(() => {});

        await act(async () => {
            focusManager.setFocused(false);
            focusManager.setFocused(true);
            await new Promise((resolve) => setTimeout(resolve, 50));
        });

        expect(
            screen.getByLabelText<HTMLTextAreaElement>('report.detailsLabel')
                .value
        ).toBe('My words');
        expect(callsTo('/studysets/get-studyset')).toHaveLength(getsBefore);
    });

    it('shows the unavailable state when the set is private or missing', async () => {
        getStudyset = () => json(404, { message: 'not found' });
        renderView();

        await screen.findByText('publicView.unavailableTitle');

        expect(updateCalls()).toHaveLength(0);
    });
});

const CREDIT = {
    provider: 'openstax',
    title: 'Biology 2e',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    url: 'https://openstax.org/books/biology-2e/pages/1-introduction',
};

const aiStatusLoaded = (qc: QueryClient) =>
    waitFor(() =>
        expect(qc.getQueryData(['ai', 'status'])).toEqual({
            enabled: aiEnabled,
        })
    );

describe('ViewStudySet for your own set', () => {
    it('credits the textbook and says why AI is off, if the server has AI', async () => {
        getStudyset = () =>
            json(200, { studyset: ownedSet(ID1, { credits: [CREDIT] }) });
        const first = renderView();
        await screen.findByText('Access for free at');
        await aiStatusLoaded(first.qc);
        expect(screen.queryByText('setCredit.aiOff')).toBeNull();
        first.unmount();

        aiEnabled = true;
        renderView();
        expect(await screen.findByText('setCredit.aiOff')).toBeTruthy();
    });

    it('has no AI note on a set without credits', async () => {
        aiEnabled = true;
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        const { qc } = renderView();
        await screen.findByText('Owned set');
        await aiStatusLoaded(qc);
        expect(screen.queryByText('setCredit.aiOff')).toBeNull();
    });

    it('renders the owner view and never calls the public endpoint', async () => {
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        renderView();

        await screen.findByText('viewStudySet.backToStudySets');
        await waitFor(() => expect(updateCalls()).toHaveLength(1));
        expect(publicCalls()).toHaveLength(0);
    });

    describe('with its real filters', () => {
        beforeEach(() => {
            showRealFilters = true;
        });
        afterEach(() => {
            showRealFilters = false;
        });
        const CARDS = [
            { ...EMPTY_CARD, cardUUID: '1', term: 'Apple', categories: ['Fruit'] },
        ];

        it('has the title as its only h1, then the panel and the card count', async () => {
            getStudyset = () =>
                json(200, { studyset: ownedSet(ID1, { cards: CARDS }) });
            renderView();
            await screen.findByText('Owned set');
            expect(
                screen
                    .getAllByRole('heading')
                    .map((h) => [h.tagName, h.textContent])
            ).toEqual([
                ['H1', 'Owned set'],
                ['H2', 'study panel'],
                ['H2', '1 viewStudySet.card'],
            ]);
            expect(
                screen.getByRole('region', { name: '1 viewStudySet.card' })
            ).toBeTruthy();
        });

        it('keeps a heading for the cards when the count is turned off', async () => {
            const set = ownedSet(ID1);
            getStudyset = () =>
                json(200, {
                    studyset: {
                        ...set,
                        metadata: { ...set.metadata, cardCountVisible: false },
                    },
                });
            renderView();
            await screen.findByText('Owned set');
            expect(
                screen.getByRole('region', { name: 'studysetSettings.cards' })
            ).toBeTruthy();
        });

        it('says which cards a tab studies', async () => {
            getStudyset = () =>
                json(200, {
                    studyset: ownedSet(ID1, {
                        cards: CARDS,
                        categories: ['Fruit'],
                    }),
                });
            renderView();
            await screen.findByText('Owned set');
            expect(screen.queryByText(/^study:scope/)).toBeNull();
            fireEvent.click(
                screen.getByRole('tab', { name: 'viewStudySet.important' })
            );
            expect(screen.getByText('study:scope.starred')).toBeTruthy();
            fireEvent.click(screen.getByRole('tab', { name: 'Fruit' }));
            expect(screen.getByText('study:scope.category')).toBeTruthy();
        });
    });

    it('puts studying before the details, and the side panels before the cards', async () => {
        getStudyset = () =>
            json(200, {
                studyset: ownedSet(ID1, {
                    description: 'About fruit',
                    cards: [{ ...EMPTY_CARD, cardUUID: '1', term: 'Apple' }],
                }),
            });
        renderView();
        const inOrder = [
            await screen.findByText('Owned set'),
            screen.getByText('study panel'),
            screen.getByText('About fruit'),
            screen.getByText('notes drawer'),
            screen.getByText('Apple'),
            screen.getByRole('button', { name: 'viewStudySet.updateCards' }),
        ];
        for (const [i, element] of inOrder.slice(1).entries()) {
            expect(
                inOrder[i]!.compareDocumentPosition(element) &
                    Node.DOCUMENT_POSITION_FOLLOWING
            ).toBeTruthy();
        }
    });

    it('leaves Update Cards out of an empty set', async () => {
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        renderView();
        await screen.findByText('Owned set');
        expect(screen.queryByText('viewStudySet.updateCards')).toBeNull();
    });

    it('calls a set with a blank title untitled', async () => {
        getStudyset = () =>
            json(200, { studyset: ownedSet(ID1, { title: ' ' }) });
        renderView();
        await screen.findByRole('heading', {
            level: 1,
            name: 'home.untitledSet',
        });
    });

    it('opens the labels dialog from a named button (#400)', async () => {
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        renderView();

        await screen.findByText('Owned set');
        fireEvent.click(
            screen.getByRole('button', { name: 'viewStudySet.manageLabels' })
        );
        expect(useGlobalStore.getState().labelsDialogProps).toMatchObject({
            open: true,
            studysetUUID: ID1,
        });
    });

    it('does not fall back on a server error', async () => {
        getStudyset = () => json(500, { message: 'boom' });
        const { container } = renderView();

        await waitFor(() =>
            expect(callsTo('/studysets/get-studyset').length).toBeGreaterThan(0)
        );
        await waitFor(() =>
            expect(container.querySelector('.MuiSkeleton-root')).toBeNull()
        );
        expect(screen.getByText('viewStudySet.backToStudySets')).toBeTruthy();
        expect(screen.queryByRole('heading')).toBeNull();
        expect(publicCalls()).toHaveLength(0);
    });

    it('credits the creator', async () => {
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        renderView();

        await screen.findByText('Owned set');
        expect(screen.getByText('viewStudySet.createdBy')).toBeTruthy();
    });

    // A set made by an account without a username stores null (#226).
    it('leaves out the credit when the set has no username', async () => {
        getStudyset = () =>
            json(200, { studyset: ownedSet(ID1, { username: null }) });
        renderView();

        await screen.findByText('Owned set');
        expect(screen.queryByText('viewStudySet.createdBy')).toBeNull();
    });
});

const classSet = (studysetUUID = ID1, userUUID = TEACHER) =>
    ownedSet(studysetUUID, {
        title: 'Class set',
        userUUID,
        username: 'mrs-k',
        cards: [
            {
                cardUUID: '55555555-5555-4555-8555-555555555555',
                term: 'Mitochondria',
                definition: 'Powerhouse',
                categories: [],
                important: false,
                notes: [],
                files: [],
            },
        ],
    });

const classesOn = () =>
    json(200, { enabled: true, policy: 'admin_approved', status: 'none' });

describe('ViewStudySet for a class set', () => {
    it('opens a cached class set without asking for an owned set', async () => {
        await classSetRepository.put(classSet() as never);
        classStudyset = () => Promise.reject(new TypeError('offline'));
        renderView();

        await screen.findByText('classSet.readOnly');
        expect(screen.getByText('Class set')).toBeTruthy();
        expect(callsTo('/studysets/get-studyset')).toHaveLength(0);
        expect(updateCalls()).toHaveLength(0);
    });

    it('goes straight to the class read from a Sets tab link', async () => {
        routeState = { classId: 'c1' };
        classStudyset = () => json(200, { studyset: classSet() });
        renderView();

        await screen.findByText('classSet.readOnly');
        expect(callsTo('/studysets/get-studyset')).toHaveLength(0);
        await waitFor(async () =>
            expect(await getDatabase().classSets.get(ID1)).toBeTruthy()
        );
    });

    it('shows a teacher their own set from a Sets tab link as the owner view', async () => {
        routeState = { classId: 'c1' };
        classStudyset = () => json(200, { studyset: classSet(ID1, VIEWER) });
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        renderView();

        await screen.findByText('viewStudySet.backToStudySets');
        expect(screen.queryByText('classSet.readOnly')).toBeNull();
        expect(await getDatabase().classSets.count()).toBe(0);
    });

    it('falls back to the class read after an owned 404', async () => {
        getStudyset = () => json(404, { message: 'not found' });
        teacherStatus = classesOn;
        classStudyset = () => json(200, { studyset: classSet() });
        renderView();

        await screen.findByText('classSet.readOnly');
        expect(publicCalls()).toHaveLength(0);
    });

    it('shows a listed set as public, never as a class set', async () => {
        getStudyset = () => json(404, { message: 'not found' });
        teacherStatus = classesOn;
        getPublicStudyset = () => json(200, { studyset: publicSet() });
        renderView();

        await screen.findByText("Someone else's set");
        expect(screen.queryByText('classSet.readOnly')).toBeNull();
        expect(callsTo(`/classes/studysets/${ID1}`)).toHaveLength(1);
        expect(await getDatabase().classSets.count()).toBe(0);
    });

    it('never asks for a class set while classes are off', async () => {
        getStudyset = () => json(404, { message: 'not found' });
        getPublicStudyset = () => json(200, { studyset: publicSet() });
        renderView();

        await screen.findByText("Someone else's set");
        expect(callsTo(`/classes/studysets/${ID1}`)).toHaveLength(0);
    });

    it('says so when a first open fails with no copy on this device', async () => {
        routeState = { classId: 'c1' };
        classStudyset = () => json(500, { message: 'boom' });
        renderView();

        await screen.findByText('classSet.loadFailed');
    });

    it('drops a cached copy once the class read says it is gone', async () => {
        await classSetRepository.put(classSet() as never);
        classStudyset = () => json(404, { message: 'Not found' });
        getStudyset = () => json(404, { message: 'not found' });
        renderView();

        await screen.findByText('publicView.unavailableTitle');
        expect(screen.queryByText('classSet.readOnly')).toBeNull();
        expect(await getDatabase().classSets.count()).toBe(0);
    });
});

describe('ViewStudySet card search', () => {
    it('filters both layouts, combines with a tab, and clears the search', async () => {
        showRealFilters = true;
        try {
            getStudyset = (id) => json(200, {
                studyset: ownedSet(id, {
                    cards: [
                        { ...EMPTY_CARD, cardUUID: '1', term: 'Apple', definition: 'Fruit', important: true },
                        { ...EMPTY_CARD, cardUUID: '2', term: 'Pear', definition: 'Fruit' },
                        { ...EMPTY_CARD, cardUUID: '3', term: 'Train', definition: 'Vehicle' },
                    ],
                }),
            });
            const { rerender } = renderView();
            const search = await screen.findByRole('textbox', { name: 'viewStudySet.searchCards' });
            fireEvent.change(search, { target: { value: 'FRUIT' } });
            expect(screen.getAllByTestId('list-card').map((card) => card.textContent)).toEqual(['Apple', 'Pear']);

            // A match keeps its number in the set.
            fireEvent.change(search, { target: { value: 'train' } });
            expect(screen.getByTestId('list-card').dataset.number).toBe('3');
            fireEvent.change(search, { target: { value: 'FRUIT' } });

            fireEvent.click(screen.getByRole('tab', { name: 'viewStudySet.important' }));
            expect(screen.getAllByTestId('list-card').map((card) => card.textContent)).toEqual(['Apple']);
            fireEvent.click(screen.getByTitle('viewStudySet.gridView'));
            expect(screen.getAllByTestId('grid-card').map((card) => card.textContent)).toEqual(['Apple']);

            fireEvent.change(search, { target: { value: 'vehicle' } });
            expect(screen.queryAllByTestId('grid-card')).toHaveLength(0);
            expect(screen.getByRole('status').textContent).toBe('viewStudySet.noCardsSearch');
            fireEvent.click(screen.getByRole('button', { name: 'viewStudySet.clearSearch' }));
            expect(screen.getAllByTestId('grid-card').map((card) => card.textContent)).toEqual(['Apple']);

            fireEvent.change(search, { target: { value: 'apple' } });
            routeId = ID2;
            rerender();
            const nextSearch = await screen.findByRole<HTMLInputElement>('textbox', {
                name: 'viewStudySet.searchCards',
            });
            expect(nextSearch.value).toBe('');
        } finally {
            showRealFilters = false;
        }
    });
});

describe('ViewStudySet layout (#197)', () => {
    const withLayout = (id: string, viewSetLayout?: string) => {
        const set = ownedSet(id);
        return { ...set, metadata: { ...set.metadata, viewSetLayout } };
    };
    const layoutWrites = () =>
        updateCalls()
            .map((_, index) => updateBody(index))
            .filter((body) => body.isMetadataUpdate)
            .map((body) => body.updates);
    const shownLayout = () => screen.getByTestId('view-mode').textContent;
    const settle = () =>
        act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    it('opens in the stored layout without saving it again', async () => {
        getStudyset = () => json(200, { studyset: withLayout(ID1, 'grid') });
        renderView();

        await waitFor(() => expect(shownLayout()).toBe('grid'));
        await waitFor(() => expect(updateCalls()).toHaveLength(1));
        await settle();
        expect(layoutWrites()).toEqual([]);
    });

    it('goes back to the list for a set with no stored layout', async () => {
        getStudyset = (id) =>
            json(200, { studyset: withLayout(id, id === ID1 ? 'grid' : undefined) });
        const { rerender } = renderView();
        await waitFor(() => expect(shownLayout()).toBe('grid'));

        routeId = ID2;
        rerender();
        await waitFor(() => expect(updateCalls()).toHaveLength(2));
        await settle();
        expect(shownLayout()).toBe('list');
        expect(layoutWrites()).toEqual([]);
    });

    it('saves every pick, so a quick change back wins over the first save', async () => {
        getStudyset = () => json(200, { studyset: withLayout(ID1, 'list') });
        renderView();
        await waitFor(() => expect(updateCalls()).toHaveLength(1));

        fireEvent.click(screen.getByTitle('viewStudySet.gridView'));
        fireEvent.click(screen.getByTitle('viewStudySet.listView'));
        await waitFor(() =>
            expect(layoutWrites()).toEqual([
                { viewSetLayout: 'grid' },
                { viewSetLayout: 'list' },
            ])
        );
        await settle();
        expect(shownLayout()).toBe('list');
    });
});

describe('ViewStudySet offline', () => {
    const offline = () => Promise.reject(new TypeError('Failed to fetch'));

    const seedCopy = (overrides: Record<string, unknown> = {}) =>
        getDatabase().offlineSets.put({
            ...ownedSet(ID1, { userUUID: VIEWER, title: 'Saved copy' }),
            ...overrides,
            _cachedAt: 1,
        } as never);

    afterEach(() => {
        routeState = null;
    });

    it('shows the copy saved on this device when the set cannot be fetched', async () => {
        await seedCopy();
        getStudyset = offline;
        renderView();

        await screen.findByText('Saved copy');
        expect(screen.getByRole('status').textContent).toBe(
            'viewStudySet.offlineCopy'
        );
    });

    it('never records lastViewed or the layout from the device copy', async () => {
        await seedCopy();
        getStudyset = offline;
        renderView();

        await screen.findByText('Saved copy');
        expect(updateCalls()).toHaveLength(0);

        fireEvent.click(screen.getByTitle('viewStudySet.gridView'));
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
        expect(updateCalls()).toHaveLength(0);
    });

    it("does not show another account's device copy", async () => {
        await seedCopy({ userUUID: OWNER });
        getStudyset = offline;
        const { container } = renderView();

        await waitFor(() =>
            expect(container.querySelector('.MuiSkeleton-root')).toBeNull()
        );
        expect(screen.queryByText('Saved copy')).toBeNull();
        expect(screen.queryByRole('status')).toBeNull();
    });

    it('prefers the server set and shows no offline notice when the fetch works', async () => {
        await seedCopy();
        getStudyset = () => json(200, { studyset: ownedSet(ID1) });
        renderView();

        await screen.findByText('Owned set');
        expect(screen.queryByText('Saved copy')).toBeNull();
        expect(screen.queryByText('viewStudySet.offlineCopy')).toBeNull();
    });

    it('still shows the set outside your library on a 404, not the device copy', async () => {
        await seedCopy();
        getStudyset = () => json(404, { message: 'not found' });
        renderView();

        await screen.findByText('publicView.unavailableTitle');
        expect(screen.queryByText('Saved copy')).toBeNull();
        await settleOfflineSetWrites();
        expect(await offlineSetRepository.get(ID1)).toBeUndefined();
    });

    it('keeps the device copy on screen while the failed read refetches', async () => {
        await seedCopy();
        getStudyset = offline;
        const { qc, container } = renderView();

        await screen.findByText('Saved copy');
        getStudyset = () => new Promise<Response>(() => {});
        act(() => {
            void qc.refetchQueries({ queryKey: ['studysets', ID1] });
        });
        await waitFor(() =>
            expect(qc.getQueryState(['studysets', ID1])?.fetchStatus).toBe(
                'fetching'
            )
        );
        expect(screen.getByText('Saved copy')).toBeTruthy();
        expect(container.querySelector('.MuiSkeleton-root')).toBeNull();
    });

    it('opens the device copy of your own set opened from a class', async () => {
        routeState = { classId: 'c1' };
        await seedCopy();
        classStudyset = offline;
        getStudyset = offline;
        renderView();

        await screen.findByText('Saved copy');
        expect(screen.queryByText('classSet.loadFailed')).toBeNull();
    });

    it('still shows the class error for a class set with no device copy', async () => {
        routeState = { classId: 'c1' };
        classStudyset = offline;
        getStudyset = offline;
        renderView();

        await screen.findByText('classSet.loadFailed');
    });

    it('does not flash the class error before the device copy opens', async () => {
        routeState = { classId: 'c1' };
        await seedCopy();
        classStudyset = offline;
        getStudyset = offline;
        let flashed = false;
        const observer = new MutationObserver(() => {
            if (document.body.textContent?.includes('classSet.loadFailed')) {
                flashed = true;
            }
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true,
        });
        renderView();

        await screen.findByText('Saved copy');
        observer.disconnect();
        expect(flashed).toBe(false);
    });
});

// Cards mount in batches, so check that every one ends up on the page (#618).
describe('ViewStudySet with a large set', () => {
    const TOTAL = 1300;
    const cards = Array.from({ length: TOTAL }, (_, i) => ({
        ...EMPTY_CARD,
        // The last two share a UUID, as older sets can (#382).
        cardUUID: `cccccccc-cccc-4ccc-8ccc-${String(Math.min(i, TOTAL - 2)).padStart(12, '0')}`,
        term: `term ${i + 1}`,
        important: i % 2 === 0,
    }));
    const allTerms = cards.map(({ term }) => term);
    const termsIn = (testId: string) =>
        screen.getAllByTestId(testId).map((card) => card.textContent);

    const LONG = { timeout: 5000 };
    const hasAll = (testId: string) =>
        waitFor(() => expect(termsIn(testId)).toEqual(allTerms), LONG);

    afterEach(() => {
        showRealFilters = false;
    });

    it.each([
        ['list', 'list-card'],
        ['grid', 'grid-card'],
    ])('has every card on the page in the %s, also after a search or a tab', async (layout, testId) => {
        showRealFilters = true;
        const set = ownedSet(ID1, { cards });
        getStudyset = () =>
            json(200, {
                studyset: {
                    ...set,
                    metadata: { ...set.metadata, viewSetLayout: layout },
                },
            });
        renderView();
        await hasAll(testId);
        if (layout === 'list') {
            expect(
                screen.getAllByTestId(testId).map((card) => card.dataset.number)
            ).toEqual(cards.map((_, i) => String(i + 1)));
        }

        const search = screen.getByRole('textbox', {
            name: 'viewStudySet.searchCards',
        });
        // A card that still matches stays, or its audio would stop.
        const match = screen.getAllByTestId(testId)[1296];
        fireEvent.change(search, { target: { value: 'term' } });
        expect(termsIn(testId)).toEqual(allTerms);
        fireEvent.change(search, { target: { value: 'term 1297' } });
        await waitFor(() => expect(termsIn(testId)).toEqual(['term 1297']));
        expect(screen.getByTestId(testId)).toBe(match);
        fireEvent.change(search, { target: { value: '' } });
        await hasAll(testId);

        const [all, important] = screen.getAllByRole('tab');
        fireEvent.click(important!);
        await waitFor(() => expect(termsIn(testId)).toHaveLength(TOTAL / 2), LONG);
        fireEvent.click(all!);
        await hasAll(testId);
    }, 25_000);
});
