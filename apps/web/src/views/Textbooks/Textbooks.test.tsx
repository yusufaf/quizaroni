// @vitest-environment jsdom
import { StrictMode } from 'react';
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
    within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import {
    Link,
    MemoryRouter,
    Route,
    Routes,
    useLocation,
} from 'react-router-dom';
import en from 'i18n/locales/en/common.json';
import explore from 'i18n/locales/en/explore.json';
import { createLightTheme } from 'shared/theme/themes';
import type { NewStudyset } from 'state/api/studysetsAPI';
import { useImportSetsStore } from 'state/stores/importSets';
import Import from 'views/Import/Import';
import { testBook, testBookList, testCourse } from '../../testing/textbooks';
import AddChapters from './AddChapters';
import Textbooks from './Textbooks';

const createSet = vi.hoisted(() => vi.fn());
const createSource = vi.hoisted(() => vi.fn());
const library = vi.hoisted(() => ({
    titles: [] as string[],
    chapters: [] as number[],
}));
vi.mock('state/api/studysetsAPI', () => ({
    useCreateStudyset: (source: string) => {
        createSource(source);
        return { mutateAsync: createSet };
    },
    useGetAllStudysets: () => ({
        data: {
            studysets: [
                ...library.titles.map((title) => ({ title })),
                ...library.chapters.map((chapter) => ({
                    title: 'Renamed',
                    metadata: { textbook: { slug: 'pond-life-2e', chapter } },
                })),
            ],
        },
        isFetching: false,
        isError: false,
        isPaused: false,
    }),
}));
vi.mock('react-toastify', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));

const ok = (set: NewStudyset) => ({
    studyset: { studysetUUID: set.studysetUUID },
});

const replies: Record<string, () => Response> = {};
const setReplies = () => {
    replies['/api/textbooks/status'] = () => Response.json({ enabled: true });
    replies['/api/textbooks'] = () => Response.json(testBookList);
    replies[`/api/textbooks/${testBook.slug}`] = () => Response.json(testBook);
};
const missing = () => new Response('{}', { status: 404 });

const Where = () => {
    const { pathname, search } = useLocation();
    return (
        <>
            <p data-testid="where">{pathname + search}</p>
            <Link to="/import">to import</Link>
            <Link to="/textbooks/shop-sums/add">to shop sums</Link>
        </>
    );
};

const theme = createLightTheme();
const renderAt = (
    path: string,
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) =>
    render(
        <StrictMode>
            <QueryClientProvider client={client}>
                <ThemeProvider theme={theme}>
                    <MemoryRouter initialEntries={[path]}>
                        <Where />
                        <Routes>
                            <Route path="/textbooks" element={<Textbooks />} />
                            <Route
                                path="/textbooks/:slug/add"
                                element={<AddChapters />}
                            />
                            <Route path="/import" element={<Import />} />
                            <Route path="*" element={null} />
                        </Routes>
                    </MemoryRouter>
                </ThemeProvider>
            </QueryClientProvider>
        </StrictMode>
    );

const bookPath = `/textbooks/${testBook.slug}`;
const addPath = `${bookPath}/add`;
const where = () => screen.getByTestId('where').textContent;
const click = (name: string | RegExp) =>
    fireEvent.click(screen.getByRole('button', { name }));
const box = (name: string | RegExp) =>
    screen.getByRole<HTMLInputElement>('checkbox', { name });
const openBook = async () => {
    renderAt(addPath);
    await screen.findByRole('heading', { name: 'Choose chapters' });
};

beforeAll(async () => {
    await i18next.use(initReactI18next).init({
        lng: 'en',
        resources: { en: { common: en, explore } },
        defaultNS: 'common',
        interpolation: { escapeValue: false },
    });
});
beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setReplies();
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => (replies[url] ?? missing)())
    );
    library.titles = [];
    library.chapters = [];
    createSet.mockReset();
    createSet.mockImplementation(async (set: NewStudyset) => ok(set));
    useImportSetsStore.setState({
        status: 'idle',
        format: null,
        origin: null,
        items: [],
        openPage: null,
    });
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Textbooks', () => {
    it('lists the books, with chips only for subjects that have one', async () => {
        renderAt('/textbooks');
        const link = await screen.findByRole('link', { name: 'Pond Life 2e' });
        expect(link.getAttribute('href')).toBe(bookPath);
        expect(screen.getByText('3 chapters · 6 Cards')).toBeTruthy();
        expect(screen.getByRole('status').textContent).toBe('2 books');

        const chips = within(
            screen.getByRole('group', { name: 'Filter by subject' })
        ).getAllByRole('button');
        expect(chips.map((chip) => chip.textContent)).toEqual([
            'All',
            'Science',
            'Business & economics',
        ]);

        click('Science');
        expect(screen.queryByRole('link', { name: 'Shop Sums' })).toBeNull();
        expect(where()).toBe('/textbooks?subject=science');
    });

    it('lists language courses, but none it cannot credit', async () => {
        const course = { ...testCourse, chapters: 2, cards: 3, skipped: 2 };
        replies['/api/textbooks'] = () =>
            Response.json({
                ...testBookList,
                languageBooks: [
                    course,
                    {
                        ...course,
                        slug: 'new',
                        title: 'From a new publisher',
                        credit: { ...course.credit, provider: 'new' },
                    },
                ],
            });
        renderAt('/textbooks?subject=languages');
        await screen.findByRole('link', { name: 'Elementary Spanish I' });
        expect(screen.getByText('2 lessons · 3 Cards')).toBeTruthy();
        expect(screen.getByRole('status').textContent).toBe('1 book');
        click('All');
        expect(screen.getByRole('status').textContent).toBe('3 books');
    });

    it('lists the books of a server that has no language courses', async () => {
        const { languageBooks: _, ...older } = testBookList;
        replies['/api/textbooks'] = () => Response.json(older);
        renderAt('/textbooks');
        await screen.findByRole('link', { name: 'Pond Life 2e' });
        expect(screen.getByRole('status').textContent).toBe('2 books');
    });

    it('searches by words in any order and keeps the search in the URL', async () => {
        renderAt('/textbooks');
        fireEvent.change(await screen.findByLabelText('Search books'), {
            target: { value: 'life POND' },
        });
        expect(screen.getByRole('link', { name: 'Pond Life 2e' })).toBeTruthy();
        expect(screen.getByRole('status').textContent).toBe('1 book');
        await vi.waitFor(() => expect(where()).toBe('/textbooks?q=life+POND'));
    });

    it('starts from the search in the URL', async () => {
        renderAt('/textbooks?q=shop');
        expect(
            await screen.findByRole('link', { name: 'Shop Sums' })
        ).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Pond Life 2e' })).toBeNull();
    });

    it('explains a book without key terms and offers other ways', async () => {
        renderAt('/textbooks?q=pebble');
        expect(
            await screen.findByText(/don't have key terms for Pebble Studies/)
        ).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Create a set' })).toBeTruthy();
    });

    it('finds a book that the chosen subject hides', async () => {
        renderAt('/textbooks?subject=business-economics&q=pond');
        await screen.findByText('Books in other subjects match your search.');
        expect(screen.queryByText(/don't have/)).toBeNull();
        click('Search all subjects');
        expect(screen.getByRole('link', { name: 'Pond Life 2e' })).toBeTruthy();
        expect(document.activeElement).toBe(
            screen.getByLabelText('Search books')
        );
    });

    it('ignores a subject that has no books', async () => {
        renderAt('/textbooks?subject=law');
        await screen.findByRole('link', { name: 'Pond Life 2e' });
        expect(
            screen
                .getByRole('button', { name: 'All' })
                .getAttribute('aria-pressed')
        ).toBe('true');
    });

    it('explains a book nobody has heard of', async () => {
        renderAt('/textbooks?q=zzz');
        expect(
            await screen.findByText(/don't have this book's key terms/)
        ).toBeTruthy();
    });

    it('is not there when the server has it off', async () => {
        replies['/api/textbooks'] = missing;
        renderAt('/textbooks');
        await vi.waitFor(() =>
            expect(screen.queryByRole('heading', { name: 'Textbooks' })).toBe(
                null
            )
        );
    });

    it('can try again when the books cannot be loaded', async () => {
        replies['/api/textbooks'] = () => new Response('{}', { status: 502 });
        renderAt('/textbooks');
        await screen.findByText("Couldn't load the textbooks.");
        setReplies();
        click('Try again');
        expect(document.activeElement?.textContent).toBe('Textbooks');
        expect(
            await screen.findByRole('link', { name: 'Pond Life 2e' })
        ).toBeTruthy();
    });
});

describe('AddChapters', () => {
    it('links back to the book', async () => {
        await openBook();
        expect(
            screen
                .getByRole('link', { name: testBook.title })
                .getAttribute('href')
        ).toBe(bookPath);
    });

    it('starts with nothing ticked and shows a mixed state', async () => {
        await openBook();
        const next = screen.getByRole<HTMLButtonElement>('button', {
            name: 'Continue',
        });
        expect(next.disabled).toBe(true);
        const all = box('Select all chapters');

        fireEvent.click(box(/Ducks/));
        expect(all.indeterminate).toBe(true);
        expect(screen.getByRole('status').textContent).toBe(
            '1 chapter selected · 2 Cards'
        );

        fireEvent.click(all);
        expect(all.checked).toBe(true);
        expect(all.indeterminate).toBe(false);
        expect(screen.getByRole('status').textContent).toBe(
            '3 chapters selected · 6 Cards'
        );

        fireEvent.click(all);
        expect(next.disabled).toBe(true);
    });

    it("previews a chapter's cards", async () => {
        await openBook();
        const button = screen.getByRole('button', {
            name: 'Preview chapter 2, Newts',
        });
        expect(button.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(button);
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(screen.getByText('Definition 2a')).toBeTruthy();
        expect(screen.queryByText('Definition 1a')).toBeNull();
    });

    it('makes one credited set per chapter, in book order', async () => {
        await openBook();
        fireEvent.click(box(/Reeds/));
        fireEvent.click(box(/Ducks/));
        click('Continue');
        expect(document.activeElement?.textContent).toBe('Check your new sets');
        click('Create 2 sets');
        await screen.findByRole('heading', { name: 'Created 2 sets' });

        expect(createSource).toHaveBeenLastCalledWith('textbook');
        const sets = createSet.mock.calls.map(([set]) => set as NewStudyset);
        expect(sets.map((set) => set.title)).toEqual([
            'Pond Life 2e, Ch. 1: Ducks',
            'Pond Life 2e, Ch. 3: Reeds',
        ]);
        expect(sets[0]).toMatchObject({
            labels: ['Pond Life 2e'],
            credits: [testBook.credit],
            metadata: { textbook: { slug: testBook.slug, chapter: 1 } },
            cards: [
                { term: 'Term 1a', definition: 'Definition 1a' },
                { term: 'Term 1b', definition: 'Definition 1b' },
            ],
        });

        click('Choose more chapters');
        expect(document.activeElement?.textContent).toBe('Choose chapters');
        expect(box(/Ducks/).checked).toBe(false);
    });

    it("makes a course's sets with its languages", async () => {
        const path = `/textbooks/${testCourse.slug}`;
        replies[`/api${path}`] = () => Response.json(testCourse);
        renderAt(`${path}/add`);
        await screen.findByRole('heading', { name: 'Choose lessons' });
        fireEvent.click(box('Select all lessons'));
        expect(screen.getByText('2 lessons selected · 3 Cards')).toBeTruthy();
        click('Continue');
        click('Create 2 sets');
        await screen.findByRole('heading', { name: 'Created 2 sets' });
        for (const [set] of createSet.mock.calls) {
            expect((set as NewStudyset).metadata).toMatchObject(
                testCourse.languages!
            );
        }
        expect(
            screen.getByRole('button', { name: 'Choose more lessons' })
        ).toBeTruthy();
    });

    it('keeps a tick when the book changes on the server', async () => {
        const client = new QueryClient();
        renderAt(addPath, client);
        await screen.findByRole('heading', { name: 'Choose chapters' });
        fireEvent.click(box(/Ducks/));
        const [ducks, ...rest] = testBook.chapters;
        replies[`/api/textbooks/${testBook.slug}`] = () =>
            Response.json({
                ...testBook,
                chapters: [
                    { ...ducks!, cards: ducks!.cards.slice(1) },
                    ...rest,
                ],
            });
        await act(() => client.invalidateQueries());
        await screen.findByText('1 chapter selected · 1 Card');
        expect(box(/Ducks/).checked).toBe(true);
    });

    it('keeps the ticks when going back', async () => {
        await openBook();
        fireEvent.click(box(/Newts/));
        click('Continue');
        click('Back');
        expect(document.activeElement?.textContent).toBe('Choose chapters');
        expect(box(/Newts/).checked).toBe(true);
    });

    it('skips a chapter already in the library unless asked to copy it', async () => {
        library.titles = ['Pond Life 2e, Ch. 1: Ducks'];
        await openBook();
        expect(box(/Ducks.*Already in your sets/)).toBeTruthy();
        fireEvent.click(box('Select all chapters'));
        click('Continue');
        expect(
            screen.getByRole('button', { name: 'Create 2 sets' })
        ).toBeTruthy();
        click('Import as copy');
        click('Create 3 sets');
        await screen.findByRole('heading', { name: 'Created 3 sets' });
        expect((createSet.mock.calls[0]![0] as NewStudyset).title).toBe(
            'Pond Life 2e, Ch. 1: Ducks Copy'
        );
    });

    it('skips a chapter whose set was renamed', async () => {
        library.chapters = [2];
        await openBook();
        expect(box(/Newts.*Already in your sets/)).toBeTruthy();
        fireEvent.click(box('Select all chapters'));
        click('Continue');
        click('Create 2 sets');
        await screen.findByRole('heading', { name: 'Created 2 sets' });
        expect(
            createSet.mock.calls.map(([set]) => (set as NewStudyset).title)
        ).toEqual(['Pond Life 2e, Ch. 1: Ducks', 'Pond Life 2e, Ch. 3: Reeds']);
    });

    it('is not found when the book is unknown', async () => {
        renderAt('/textbooks/nope/add');
        await vi.waitFor(() =>
            expect(screen.queryByRole('link', { name: 'All textbooks' })).toBe(
                null
            )
        );
    });
});

describe('a run started from a textbook', () => {
    it('makes the import page wait, and link back', async () => {
        const finish: (() => void)[] = [];
        createSet.mockImplementation(
            (set: NewStudyset) =>
                new Promise((resolve) => finish.push(() => resolve(ok(set))))
        );
        await openBook();
        fireEvent.click(box(/Ducks/));
        click('Continue');
        click('Create set');
        fireEvent.click(screen.getByText('to import'));

        expect(screen.getByText(/still being created/)).toBeTruthy();
        expect(
            screen
                .getByRole('link', { name: 'Open that page' })
                .getAttribute('href')
        ).toBe(addPath);
        expect(screen.queryByLabelText('Text to import')).toBeNull();

        await act(async () => finish[0]!());
        expect(screen.getByLabelText('Text to import')).toBeTruthy();
        expect(where()).toBe('/import');
    });

    it('keeps its failures for the textbook, not the import page', async () => {
        createSet.mockRejectedValue(new Error('nope'));
        await openBook();
        fireEvent.click(box(/Ducks/));
        click('Continue');
        click('Create set');
        await screen.findByRole('heading', {
            name: "Couldn't create your sets",
        });

        fireEvent.click(screen.getByText('to import'));
        expect(
            screen.getByText(/1 set from another page wasn't created/)
        ).toBeTruthy();
        expect(screen.getByLabelText('Text to import')).toBeTruthy();

        fireEvent.click(screen.getByRole('link', { name: 'Open that page' }));
        expect(
            await screen.findByRole('heading', {
                name: "Couldn't create your sets",
            })
        ).toBeTruthy();
    });

    it('keeps its failures when another book is opened', async () => {
        replies['/api/textbooks/shop-sums'] = () =>
            Response.json({
                ...testBook,
                slug: 'shop-sums',
                title: 'Shop Sums',
            });
        createSet.mockRejectedValue(new Error('nope'));
        await openBook();
        fireEvent.click(box(/Ducks/));
        click('Continue');
        click('Create set');
        await screen.findByRole('heading', {
            name: "Couldn't create your sets",
        });

        fireEvent.click(screen.getByText('to shop sums'));
        await screen.findByRole('link', { name: 'Shop Sums' });
        expect(box(/Ducks/).checked).toBe(false);
        expect(
            screen
                .getByRole('link', { name: 'Open that page' })
                .getAttribute('href')
        ).toBe(addPath);
    });

    it('is offered on the import page only when the server has it on', async () => {
        const { unmount } = renderAt('/import');
        expect(
            await screen.findByRole('link', { name: 'Browse textbooks' })
        ).toBeTruthy();
        unmount();
        replies['/api/textbooks/status'] = () =>
            Response.json({ enabled: false });
        renderAt('/import');
        await act(async () => {});
        expect(
            screen.queryByRole('link', { name: 'Browse textbooks' })
        ).toBeNull();
    });
});
