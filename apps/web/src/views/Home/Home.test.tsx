// @vitest-environment jsdom
import {
    describe,
    it,
    expect,
    vi,
    beforeAll,
    beforeEach,
    afterEach,
} from 'vite-plus/test';
import {
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import i18n from 'i18n';
import Home from './Home';

const muiTheme = createLightTheme();
const SAVE_FAILED = "Couldn't save your changes. Please try again.";

const ID = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const OWNER = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-10-01T12:00:00.000Z';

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
        useSearchParams: () => [new URLSearchParams(), vi.fn()],
        Link: FakeLink,
        NavLink: FakeLink,
    };
});

// It reads the session, which this test doesn't provide.
vi.mock('./DueAssignments', () => ({ default: () => null }));
vi.mock('./DriveBackupBanner', () => ({ default: () => null }));

const due = vi.hoisted(() => ({
    counts: undefined as Map<string, number> | undefined,
}));
vi.mock('shared/hooks/useDueCountsBySet', () => ({
    useDueCountsBySet: () => due.counts,
}));

vi.mock('theme/useTheme', () => ({
    useTheme: () => ({ muiTheme }),
}));

const validSet = {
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
    studysetUUID: ID,
    title: 'Biology Basics',
    username: 'owner',
    userUUID: OWNER,
};

const otherSet = { ...validSet, studysetUUID: ID_B, title: 'Chemistry Basics' };

const json = (status: number, body: unknown) =>
    Promise.resolve(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        })
    );

// The stub has no cards or title, so isCompleteStudyset drops it.
const stub = { lastViewed: NOW, updatedAt: NOW, updatedBy: OWNER };
let studysets: Array<Record<string, unknown>> = [];
let libraryStatusCode = 200;
// Holds the library response until it resolves.
let libraryGate: Promise<void> | undefined;

const holdLibrary = () => {
    let release = () => {};
    libraryGate = new Promise((resolve) => {
        release = resolve;
    });
    return () => release();
};

const libraryRequests = () =>
    fetchMock.mock.calls.filter(([u]) =>
        (u as string).endsWith('/studysets/get-all-studysets')
    );

const VIEWS = ['table', 'grid', 'html'];

const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/users/get-user')) {
        return json(200, DEFAULT_USER_RESPONSE);
    }
    if (url.endsWith('/studysets/update-studyset')) {
        const { studysetUUID, updates } = JSON.parse(String(init?.body));
        studysets = studysets.map((set) =>
            set.studysetUUID === studysetUUID ? { ...set, ...updates } : set
        );
        const studyset = studysets.find(
            (set) => set.studysetUUID === studysetUUID
        );
        return json(200, { message: 'ok', studyset });
    }
    if (url.endsWith('/studysets/get-all-studysets')) {
        const respond = () =>
            libraryStatusCode === 200
                ? json(200, { studysets })
                : json(libraryStatusCode, { message: 'nope' });
        return libraryGate ? libraryGate.then(respond) : respond();
    }
    return json(404, { message: 'not found' });
});

const createTestClient = () =>
    new QueryClient({ defaultOptions: { queries: { retry: false } } });

const renderHome = (qc = createTestClient()) => {
    render(
        <ThemeProvider theme={muiTheme}>
            <QueryClientProvider client={qc}>
                <Home />
            </QueryClientProvider>
        </ThemeProvider>
    );
};

describe('Home', () => {
    beforeAll(async () => {
        await i18n.changeLanguage('en');
    });

    beforeEach(() => {
        studysets = [validSet, stub];
        libraryStatusCode = 200;
        libraryGate = undefined;
        due.counts = undefined;
        fetchMock.mockClear();
        vi.stubGlobal('fetch', fetchMock);
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        localStorage.clear();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it.each(['grid', 'html'])(
        'renders your sets when the list includes an item without cards (%s view)',
        async (view) => {
            localStorage.setItem('homeView', view);
            renderHome();

            expect(await screen.findByText('Biology Basics')).toBeTruthy();
        }
    );

    it.each(VIEWS)(
        'links to the import page from the toolbar (%s view)',
        async (view) => {
            localStorage.setItem('homeView', view);
            renderHome();

            await screen.findByText('Biology Basics');
            expect(
                screen
                    .getByRole('link', { name: 'Import Cards' })
                    .getAttribute('href')
            ).toBe('/import');
        }
    );

    it('has one h1, above the sets heading', async () => {
        renderHome();
        await screen.findByText('Biology Basics');
        const h1s = screen.getAllByRole('heading', { level: 1 });
        expect(h1s.map((h) => h.textContent)).toEqual(['Home']);
        expect(
            screen.getByRole('heading', { level: 2, name: 'Your Study Sets' })
        ).toBeTruthy();
    });

    describe('due cards (#784)', () => {
        const setElement = (title: string, view: string) =>
            screen
                .getByRole('link', { name: title })
                .closest<HTMLElement>(
                    view === 'grid' ? '.MuiCard-root' : '[role="row"], tr'
                )!;

        it.each(VIEWS)(
            'shows the count on sets with due cards only (%s view)',
            async (view) => {
                studysets = [validSet, otherSet];
                due.counts = new Map([[ID, 7]]);
                localStorage.setItem('homeView', view);
                renderHome();

                await screen.findByRole('link', { name: 'Biology Basics' });
                const count = view === 'grid' ? '7 cards due' : '7';
                expect(
                    within(setElement('Biology Basics', view)).getByText(count)
                ).toBeTruthy();
                const other = setElement('Chemistry Basics', view);
                expect(other.textContent).not.toMatch(/due/);
                const cell =
                    view === 'table'
                        ? other.querySelector('[data-field="due"]')
                        : view === 'html'
                          ? other.querySelectorAll('td')[1]
                          : undefined;
                expect(cell?.textContent ?? '').toBe('');
            }
        );

        it('shows the total and reviews the set with the most due', async () => {
            studysets = [validSet, otherSet];
            due.counts = new Map([
                [ID, 2],
                [ID_B, 5],
            ]);
            renderHome();

            expect(
                await screen.findByText('7 cards due across 2 sets')
            ).toBeTruthy();
            expect(screen.getByText('Most due: Chemistry Basics')).toBeTruthy();
            expect(
                screen
                    .getByRole('link', { name: 'Review' })
                    .getAttribute('href')
            ).toBe(`/study/${ID_B}/review`);
        });

        it('names the set when only one has cards due', async () => {
            due.counts = new Map([[ID, 1]]);
            renderHome();

            const total = await screen.findByText('1 card due across 1 set');
            expect(total.parentElement!.textContent).toContain(
                'Biology Basics'
            );
        });

        it('says nothing when nothing is due', async () => {
            due.counts = new Map();
            renderHome();

            await screen.findByText('Biology Basics');
            expect(screen.queryByRole('link', { name: 'Review' })).toBeNull();
        });
    });

    it('credits the creator on a grid card', async () => {
        localStorage.setItem('homeView', 'grid');
        renderHome();

        await screen.findByText('Biology Basics');
        expect(screen.getByText('Created by owner')).toBeTruthy();
    });

    // A set made by an account without a username stores null (#226).
    it('leaves out the credit when the set has no username', async () => {
        studysets = [{ ...validSet, username: null }, stub];
        localStorage.setItem('homeView', 'grid');
        renderHome();

        await screen.findByText('Biology Basics');
        expect(screen.queryByText(/Created by/)).toBeNull();
    });

    it('gives each grid card its own key', async () => {
        studysets = [validSet, otherSet, stub];
        localStorage.setItem('homeView', 'grid');
        renderHome();

        await screen.findByText('Chemistry Basics');
        const keyErrors = vi
            .mocked(console.error)
            .mock.calls.filter(([msg]) => String(msg).includes('key'));
        expect(keyErrors).toEqual([]);
    });

    // The name stays put and aria-pressed carries the state (#405).
    it.each(['grid', 'table'])(
        'marks the favorite button as pressed once saved (%s view)',
        async (view) => {
            localStorage.setItem('homeView', view);
            renderHome();

            const favorite = await screen.findByRole('button', {
                name: 'Favorite',
            });
            expect(favorite.getAttribute('aria-pressed')).toBe('false');
            fireEvent.click(favorite);

            await waitFor(() =>
                expect(
                    screen
                        .getByRole('button', { name: 'Favorite' })
                        .getAttribute('aria-pressed')
                ).toBe('true')
            );
        }
    );

    // Favorite leaves the menu open while its save updates the list (#227, #418).
    it('keeps the context menu on its set after its favorite saves', async () => {
        studysets = [validSet, otherSet, stub];
        const open = vi.fn();
        vi.stubGlobal('open', open);
        localStorage.setItem('homeView', 'table');
        renderHome();

        const row = (await screen.findByText('Chemistry Basics')).closest(
            '[data-id]'
        )!;
        fireEvent.contextMenu(row);
        const menu = await screen.findByRole('menu');
        fireEvent.click(within(menu).getByText('Favorite'));

        expect(
            await within(screen.getByRole('menu')).findByText('Unfavorite')
        ).toBeTruthy();
        // Only the mount fetch: the save writes its response into the list.
        expect(libraryRequests()).toHaveLength(1);
        fireEvent.click(
            within(screen.getByRole('menu')).getByText('View in new tab')
        );
        expect(open).toHaveBeenCalledWith(
            expect.stringContaining(`/view/${ID_B}`)
        );
    });

    it('closes the context menu when its set disappears from the refreshed library', async () => {
        studysets = [validSet, otherSet, stub];
        localStorage.setItem('homeView', 'table');
        const qc = createTestClient();
        renderHome(qc);
        const row = (await screen.findByText('Chemistry Basics')).closest(
            '[data-id]'
        )!;
        fireEvent.contextMenu(row);
        expect(await screen.findByRole('menu')).toBeTruthy();

        studysets = [validSet, stub];
        await qc.invalidateQueries({ queryKey: ['studysets'] });

        expect(libraryRequests()).toHaveLength(2);
        await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    });

    it('keeps the context menu entries the same while the menu closes', async () => {
        studysets = [{ ...validSet, favorited: true }, otherSet];
        localStorage.setItem('homeView', 'table');
        renderHome();
        const row = (
            await screen.findByText(validSet.title, { selector: '[data-id] *' })
        ).closest('[data-id]')!;
        fireEvent.contextMenu(row);
        const menu = await screen.findByRole('menu');
        const entries = menu.textContent;

        fireEvent.keyDown(menu, { key: 'Escape' });

        expect(menu.isConnected).toBe(true);
        expect(menu.textContent).toBe(entries);
        await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    });

    // The fetch mock answers /users/update-metadata with a 404 (#397).
    it('toasts when saving the home view fails', async () => {
        const toastError = vi
            .spyOn(toast, 'error')
            .mockImplementation(() => '');
        localStorage.setItem('homeView', 'table');
        renderHome();
        await screen.findByText('Biology Basics');

        fireEvent.click(screen.getByTitle('Grid View'));

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(SAVE_FAILED)
        );
    });

    describe('empty library (#574)', () => {
        it.each([...VIEWS, 'folders'])(
            'offers to create or import a set (%s view)',
            async (view) => {
                studysets = [];
                localStorage.setItem('homeView', view);
                renderHome();

                const emptyState = within(
                    (
                        await screen.findByRole('heading', {
                            name: 'No study sets yet',
                        })
                    ).parentElement!
                );
                expect(
                    emptyState
                        .getByRole('link', {
                            name: 'Create Your First Study Set',
                        })
                        .getAttribute('href')
                ).toBe('/create');
                expect(
                    emptyState
                        .getByRole('link', { name: 'Import Cards' })
                        .getAttribute('href')
                ).toBe('/import');
            }
        );

        // role="grid" allows no headings, buttons or links inside it.
        it('replaces the table instead of sitting in it', async () => {
            studysets = [];
            localStorage.setItem('homeView', 'table');
            renderHome();

            await screen.findByText('No study sets yet');
            expect(screen.queryByRole('grid')).toBeNull();
        });

        // The import page caches the empty list, then makes sets.
        it.each(VIEWS)(
            'waits for a fresh list when sets were made since (%s view)',
            async (view) => {
                localStorage.setItem('homeView', view);
                const qc = createTestClient();
                qc.setQueryData(['studysets'], { studysets: [] });
                await qc.invalidateQueries({ queryKey: ['studysets'] });
                const release = holdLibrary();
                renderHome(qc);

                await waitFor(() => expect(libraryRequests()).toHaveLength(1));
                expect(screen.queryByText('No study sets yet')).toBeNull();
                expect(screen.queryByText('No results found')).toBeNull();

                release();
                expect(await screen.findByText('Biology Basics')).toBeTruthy();
            }
        );

        it('reports a failed check of an out-of-date empty list', async () => {
            libraryStatusCode = 500;
            const qc = createTestClient();
            qc.setQueryData(['studysets'], { studysets: [] });
            await qc.invalidateQueries({ queryKey: ['studysets'] });
            renderHome(qc);

            expect((await screen.findByRole('alert')).textContent).toContain(
                "Couldn't load your study sets."
            );
            expect(screen.queryByText('No study sets yet')).toBeNull();
        });

        it('stays put, with its focus, during a background refetch', async () => {
            studysets = [];
            const qc = createTestClient();
            qc.setQueryData(['studysets'], { studysets: [] });
            const release = holdLibrary();
            renderHome(qc);

            await waitFor(() => expect(libraryRequests()).toHaveLength(1));
            const create = screen.getByRole('link', {
                name: 'Create Your First Study Set',
            });
            create.focus();
            release();
            await waitFor(() => expect(qc.isFetching()).toBe(0));
            expect(document.activeElement).toBe(create);
        });
    });

    it.each(VIEWS)(
        'shows the no-results message for a search with no match (%s view)',
        async (view) => {
            localStorage.setItem('homeView', view);
            renderHome();

            await screen.findByText('Biology Basics');
            fireEvent.change(screen.getByLabelText('Search study sets'), {
                target: { value: 'zzz' },
            });

            expect(await screen.findByText('No results found')).toBeTruthy();
            expect(
                screen.queryByRole('link', {
                    name: 'Create Your First Study Set',
                })
            ).toBeNull();
        }
    );

    it('shows a match when the search starts on a later page', async () => {
        studysets = [
            {
                ...validSet,
                studysetUUID: ID_B,
                title: 'Alpha',
                lastViewed: '2026-10-02T12:00:00.000Z',
            },
            ...Array.from({ length: 6 }, (_, i) => ({
                ...validSet,
                studysetUUID: `44444444-4444-4444-8444-44444444444${i}`,
                title: `Other ${i}`,
            })),
        ];
        localStorage.setItem('homeView', 'grid');
        renderHome();

        await screen.findByText('Alpha');
        fireEvent.click(screen.getByRole('button', { name: 'Go to page 2' }));
        await waitFor(() => expect(screen.queryByText('Alpha')).toBeNull());
        fireEvent.change(screen.getByLabelText('Search study sets'), {
            target: { value: 'Alpha' },
        });

        expect(await screen.findByText('Alpha')).toBeTruthy();
    });

    it.each(VIEWS)(
        'says when the library fails to load, and retries (%s view)',
        async (view) => {
            libraryStatusCode = 500;
            localStorage.setItem('homeView', view);
            renderHome();

            const alert = await screen.findByRole('alert');
            expect(alert.textContent).toContain(
                "Couldn't load your study sets."
            );
            expect(screen.queryByText('No study sets yet')).toBeNull();

            libraryStatusCode = 200;
            fireEvent.click(
                within(alert).getByRole('button', { name: 'Retry' })
            );
            expect(await screen.findByText('Biology Basics')).toBeTruthy();
        }
    );

    it('toasts when saving table preferences fails', async () => {
        const toastError = vi
            .spyOn(toast, 'error')
            .mockImplementation(() => '');
        localStorage.setItem('homeView', 'table');
        renderHome();
        await screen.findByText('Biology Basics');

        // The Tooltip's title is the button's accessible name.
        fireEvent.click(
            screen.getByRole('button', {
                name: 'Save visible columns and density',
            })
        );

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(SAVE_FAILED)
        );
    });
});
