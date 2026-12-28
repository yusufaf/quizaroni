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
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DndContextProps, DragEndEvent } from '@dnd-kit/core';
import { DEFAULT_USER_RESPONSE, EMPTY_CARD } from 'shared/constants';
import type {
    Card,
    CardFileMetadata,
    Studyset,
    ViewSetLayout,
} from 'shared/types';
import { settleOfflineSetWrites } from 'state/api/studysetsAPI';
import { resetDatabase } from 'state/local/db';
import { useAIChatStore } from 'state/stores/aiChat';
import ViewStudySet from './ViewStudySet';

// Which cards rendered, with the real cards and saves. A card counts as
// rendered when its media does.

const ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-10-01T12:00:00.000Z';
const muiTheme = createTheme();

const log = vi.hoisted(() => ({
    cards: [] as string[],
    pages: 0,
    tabs: 0,
    drop: undefined as ((event: DragEndEvent) => void) | undefined,
}));

vi.mock('components/CardMedia/CardMedia', () => ({
    default: ({ files }: { files: CardFileMetadata[] }) => {
        log.cards.push(files[0]!.key);
        return null;
    },
}));
vi.mock('./StudyModesGrid/StudyModesGrid', () => ({
    default: () => {
        log.pages += 1;
        return null;
    },
}));
vi.mock('@dnd-kit/core', async (importOriginal) => {
    const original = await importOriginal<typeof import('@dnd-kit/core')>();
    return {
        ...original,
        DndContext: (props: DndContextProps) => {
            log.drop = props.onDragEnd;
            return <original.DndContext {...props} />;
        },
    };
});
vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'owner' }, isAuthenticated: true }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => vi.fn(),
    useParams: () => ({ id: ID }),
    useLocation: () => ({ pathname: `/view/${ID}`, state: null }),
    Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme }) }));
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
vi.mock('./styles', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./styles')>()),
    CategoryTabs: () => {
        log.tabs += 1;
        return null;
    },
}));
vi.mock('./NotesDrawer/NotesDrawer', () => ({ default: () => null }));
vi.mock('./AIChatPanel/AIChatPanel', () => ({ default: () => null }));
vi.mock('hooks/useFooterOverlap', () => ({ default: () => {} }));
vi.mock('components/ScrollToTopFab/ScrollToTopFab', () => ({
    default: () => null,
}));

const NAMES = ['A', 'B', 'C', 'D', 'E', 'F'];
const uuid = (name: string) =>
    `cccccccc-cccc-4ccc-8ccc-00000000000${NAMES.indexOf(name) + 1}`;
const makeCard = (name: string): Card => ({
    ...EMPTY_CARD,
    cardUUID: uuid(name),
    term: `term ${name}`,
    definition: `definition ${name}`,
    files: [
        {
            association: 'term',
            contentType: 'image/png',
            key: name,
            name: `${name}.png`,
            signedURL: `/api/files/${name}`,
            size: 1,
        },
    ],
});

let server: Studyset;
let updates: Record<string, unknown>[];

const serve = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/users/get-user')) {
        return Response.json(DEFAULT_USER_RESPONSE);
    }
    if (url.endsWith('/studysets/get-all-studysets')) {
        return Response.json({ studysets: [] });
    }
    if (url.endsWith('/studysets/update-studyset')) {
        const body = JSON.parse(String(init?.body));
        updates.push(body.updates);
        server = { ...server, ...body.updates };
        return Response.json({ message: 'ok', studyset: server });
    }
    if (url.endsWith('/studysets/get-studyset')) {
        return Response.json({ message: 'ok', studyset: server });
    }
    if (url.endsWith('/ai/status')) return Response.json({ enabled: true });
    if (url.endsWith('/teacher/status')) {
        return Response.json({ enabled: false });
    }
    return Response.json({ message: 'not found' }, { status: 404 });
};

const stars = () => screen.getAllByRole('button', { name: /markImportant$/ });
// The tabs measure themselves after a render, which lays out every card.
const expectNoTabs = () => {
    expect(log.pages).toBeGreaterThan(0);
    expect(log.tabs).toBe(0);
};
const cardsSaved = () => updates.filter((update) => update.cards);

const openSet = async (layout: ViewSetLayout) => {
    server.metadata.viewSetLayout = layout;
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 300_000 } },
    });
    render(
        <ThemeProvider theme={muiTheme}>
            <QueryClientProvider client={client}>
                <ViewStudySet />
            </QueryClientProvider>
        </ThemeProvider>
    );
    await waitFor(() => expect(stars()).toHaveLength(NAMES.length));
    if (layout === 'list') {
        await screen.findAllByRole('button', { name: /explainCard$/ });
    }
    const settle = async () => {
        await waitFor(() => {
            expect(client.isMutating()).toBe(0);
            expect(client.isFetching()).toBe(0);
        });
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    };
    // The lastViewed save lands too.
    await waitFor(() => expect(updates).toHaveLength(1));
    await settle();
    log.cards = [];
    log.pages = 0;
    log.tabs = 0;
    return settle;
};

beforeEach(() => {
    updates = [];
    server = {
        cards: NAMES.map(makeCard),
        categories: [],
        createdAt: NOW,
        description: '',
        labels: [],
        lastViewed: NOW,
        metadata: {
            backgroundColorVisible: false,
            customLabelTerminology: '',
            customTerminology: '',
            labelTerminology: 'Card',
            notesDrawerInitial: 'open',
            notesDrawerPosition: 'right',
            publiclyViewable: false,
            terminology: 'Term/Definition',
            textColorVisible: false,
        },
        studysetUUID: ID,
        title: 'Owned set',
        username: 'owner',
        userUUID: 'owner',
    } as unknown as Studyset;
    vi.stubGlobal('fetch', vi.fn(serve));
});

afterEach(async () => {
    act(() => useAIChatStore.getState().reset());
    vi.unstubAllGlobals();
    await settleOfflineSetWrites();
    await resetDatabase();
});

describe.each<ViewSetLayout>(['list', 'grid'])(
    'cards that render in the %s',
    (layout) => {
        it('starring a card renders only that card and keeps focus on its star', async () => {
            const settle = await openSet(layout);
            const star = stars()[1]!;
            star.focus();
            fireEvent.click(star);
            await waitFor(() => expect(cardsSaved()).toHaveLength(1));
            await settle();

            expect(new Set(log.cards)).toEqual(new Set(['B']));
            expectNoTabs();
            expect(server.cards.map((card) => card.important)).toEqual([
                false,
                true,
                false,
                false,
                false,
                false,
            ]);
            expect(document.activeElement).toBe(star);
            expect(star.getAttribute('aria-pressed')).toBe('true');
        });

        it('a streamed AI reply renders no card and not the page (#414)', async () => {
            await openSet(layout);
            const chat = useAIChatStore.getState();
            act(() => {
                chat.setIsStreaming(true);
                chat.appendStreamingContent('Mito');
            });
            act(() => chat.appendStreamingContent('chondria'));
            act(() => chat.setStreamingContent(''));
            act(() =>
                chat.addMessage({
                    id: 'reply',
                    role: 'assistant',
                    content: 'Mitochondria',
                    timestamp: NOW,
                })
            );
            expect(log.cards).toEqual([]);
            expect(log.pages).toBe(0);
        });
    }
);

describe('reordering in the list', () => {
    const numbersAndTerms = () =>
        screen
            .getAllByRole('heading', { level: 2 })
            .map((heading) => [
                heading.textContent,
                heading
                    .closest('.MuiCard-root')!
                    .textContent!.match(/term ([A-F])/)![1],
            ]);

    it('dropping the first card on the last renders no card', async () => {
        const settle = await openSet('list');
        act(() =>
            log.drop!({
                active: { id: uuid('A') },
                over: { id: uuid('F') },
            } as DragEndEvent)
        );
        await waitFor(() => expect(cardsSaved()).toHaveLength(1));
        await settle();

        expect(numbersAndTerms()).toEqual([
            ['Card 1', 'B'],
            ['Card 2', 'C'],
            ['Card 3', 'D'],
            ['Card 4', 'E'],
            ['Card 5', 'F'],
            ['Card 6', 'A'],
        ]);
        expect(log.cards).toEqual([]);
        expectNoTabs();
    });

    it('picking a card up renders only that card', async () => {
        await openSet('list');
        const handle = document.querySelectorAll<HTMLElement>(
            '[aria-roledescription="sortable"]'
        )[2]!;
        handle.focus();
        fireEvent.keyDown(handle, { code: 'Space' });
        await waitFor(() =>
            expect(handle.getAttribute('aria-pressed')).toBe('true')
        );
        expect(new Set(log.cards)).toEqual(new Set(['C']));
    });
});
