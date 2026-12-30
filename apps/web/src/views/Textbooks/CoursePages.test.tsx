// @vitest-environment jsdom
import { StrictMode, useState } from 'react';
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
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { toast } from 'react-toastify';
import en from 'i18n/locales/en/common.json';
import { createLightTheme } from 'shared/theme/themes';
import { HttpError } from 'state/api/apiClient';
import type { NewStudyset } from 'state/api/studysetsAPI';
import type { StudyStats } from 'state/local/repositories';
import SignedInRedirect from 'views/Login/SignedInRedirect';
import { testBook } from '../../testing/textbooks';
import ChapterPage from './ChapterPage';
import TextbookPage from './TextbookPage';

type TestSet = {
    studysetUUID: string;
    title: string;
    cards: { cardUUID: string; term: string }[];
    metadata: { textbook?: { slug: string; chapter: number } };
};

const mocks = vi.hoisted(() => ({
    createSet: vi.fn(),
    refetch: vi.fn(),
    loadProgress: vi.fn(),
    markStale: vi.fn(),
    getStudyStats: vi.fn(),
    isAuthenticated: true,
    library: { data: undefined, isError: false } as {
        data?: { studysets: unknown[] };
        isError: boolean;
    },
}));
vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: mocks.isAuthenticated }),
}));
vi.mock('state/api/authProvidersAPI', () => ({ useCanSignUp: () => true }));
vi.mock('state/api/studysetsAPI', () => ({
    useCreateStudyset: () => ({ mutateAsync: mocks.createSet }),
    useGetAllStudysets: () => ({
        ...mocks.library,
        isPaused: false,
        refetch: mocks.refetch,
    }),
}));
vi.mock('state/local/sync/cardProgressSync', () => ({
    loadCardProgress: mocks.loadProgress,
    markCardProgressStale: mocks.markStale,
}));
vi.mock('state/local/repositories', () => ({
    cardProgressRepository: { getStudyStats: mocks.getStudyStats },
}));
vi.mock('react-toastify', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

const setFor = (chapter: number, id = `set-${chapter}`): TestSet => ({
    studysetUUID: id,
    title: 'Renamed',
    cards: ['a', 'b'].map((letter) => ({
        cardUUID: `${id}-${letter}`,
        term: `Term ${chapter}${letter}`,
    })),
    metadata: { textbook: { slug: testBook.slug, chapter } },
});
let stats: Record<string, Partial<StudyStats>> = {};
const setLibrary = (...sets: TestSet[]) => {
    mocks.library.data = { studysets: sets };
};

const Where = () => {
    const { pathname, state } = useLocation();
    const from = (state as { from?: string } | null)?.from;
    return (
        <p data-testid="where">
            {pathname}
            {from && ` from ${from}`}
        </p>
    );
};
const where = () => screen.getByTestId('where').textContent;

const SignUp = () => {
    const [isDone, setIsDone] = useState(false);
    if (isDone) return <SignedInRedirect />;
    const signUp = () => {
        mocks.isAuthenticated = true;
        setIsDone(true);
    };
    return <button onClick={signUp}>Sign up</button>;
};

const theme = createLightTheme();
const renderAt = (path: string) =>
    render(
        <StrictMode>
            <QueryClientProvider client={new QueryClient()}>
                <ThemeProvider theme={theme}>
                    <MemoryRouter initialEntries={[path]}>
                        <Where />
                        <Routes>
                            <Route
                                path="/textbooks/:slug"
                                element={<TextbookPage />}
                            />
                            <Route
                                path="/textbooks/:slug/:chapter"
                                element={<ChapterPage />}
                            />
                            <Route path="/signUp" element={<SignUp />} />
                            <Route path="*" element={null} />
                        </Routes>
                    </MemoryRouter>
                </ThemeProvider>
            </QueryClientProvider>
        </StrictMode>
    );

const bookPath = `/textbooks/${testBook.slug}`;
const openBook = async () => {
    renderAt(bookPath);
    await screen.findByRole('heading', { name: 'Pond Life 2e' });
    await act(async () => {});
};
const openChapter = async (number = 1) => {
    renderAt(`${bookPath}/${number}`);
    await screen.findByRole('button', { name: 'Study' });
    await act(async () => {});
};
const rows = () =>
    within(screen.getByRole('list'))
        .getAllByRole('link')
        .map((link) => link.textContent);
const pressStudy = async (times = 1) => {
    const button = screen.getByRole('button', { name: 'Study' });
    await act(async () => {
        for (let i = 0; i < times; i++) fireEvent.click(button);
    });
};

beforeAll(async () => {
    await i18next.use(initReactI18next).init({
        lng: 'en',
        resources: { en: { common: en } },
        defaultNS: 'common',
        interpolation: { escapeValue: false },
    });
});
beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) =>
            url === `/api/textbooks/${testBook.slug}`
                ? Response.json(testBook)
                : new Response('{}', { status: 404 })
        )
    );
    stats = {};
    setLibrary();
    mocks.library.isError = false;
    mocks.isAuthenticated = true;
    mocks.loadProgress.mockResolvedValue(true);
    mocks.getStudyStats.mockImplementation(
        async (sets: TestSet[]) =>
            new Map(
                sets.map(({ studysetUUID }) => [
                    studysetUUID,
                    {
                        studied: 0,
                        due: 0,
                        lastStudied: null,
                        nextReview: null,
                        ...stats[studysetUUID],
                    },
                ])
            )
    );
    mocks.refetch.mockImplementation(async () => ({
        data: mocks.library.data,
        isSuccess: true,
    }));
    mocks.createSet.mockImplementation(async (set: NewStudyset) => ({
        studyset: { studysetUUID: set.studysetUUID },
    }));
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('without an account', () => {
    beforeEach(() => {
        sessionStorage.clear();
        mocks.isAuthenticated = false;
        // Left from an account that has just signed out.
        setLibrary(setFor(1));
    });
    afterEach(() => {
        expect(mocks.loadProgress).not.toHaveBeenCalled();
        expect(mocks.getStudyStats).not.toHaveBeenCalled();
    });

    it('lists the chapters and where to start', async () => {
        await openBook();
        expect(rows()).toEqual([
            '1. Ducks 2 Cards',
            '2. Newts 2 Cards',
            '3. Reeds 2 Cards',
        ]);
        expect(
            screen.getByRole('link', { name: 'Start: 1. Ducks' })
        ).toBeTruthy();
        expect(
            screen.queryByRole('link', { name: 'Add several chapters' })
        ).toBeNull();
    });

    const press = (name: string) =>
        fireEvent.click(screen.getByRole('button', { name }));

    it('lets them try a chapter, then asks for an account', async () => {
        renderAt(`${bookPath}/2`);
        expect(await screen.findByText('Term 2b')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Study' })).toBeNull();

        press('Try 2 cards');
        expect(screen.getByText('Card 1 of 2')).toBeTruthy();
        expect(screen.queryByText('Definition 2a')).toBeNull();
        expect(document.activeElement?.getAttribute('role')).toBe('group');
        press('Show answer');
        expect(screen.getByText('Definition 2a')).toBeTruthy();
        press('Next card');
        expect(screen.getByText('Term 2b')).toBeTruthy();
        expect(screen.queryByText('Term 2a')).toBeNull();
        press('Show answer');
        press('Next card');
        expect(
            screen.getByText(/^With an account, you can study all 2 cards\./)
        ).toBeTruthy();
        press('Try again');
        expect(screen.getByText('Card 1 of 2')).toBeTruthy();
        for (let i = 0; i < 2; i++) {
            press('Show answer');
            press('Next card');
        }
        fireEvent.click(
            screen.getByRole('link', { name: 'Create a free account' })
        );
        expect(where()).toBe(`/signUp from ${bookPath}/2`);
        expect(mocks.createSet).not.toHaveBeenCalled();

        press('Sign up');
        await vi.waitFor(() =>
            expect(where()).toMatch(/^\/study\/.+\/review$/)
        );
        expect(mocks.createSet).toHaveBeenCalledTimes(1);
        mocks.loadProgress.mockClear();
        mocks.getStudyStats.mockClear();
    });

    it('goes back to the list of cards', async () => {
        renderAt(`${bookPath}/2`);
        await screen.findByText('Term 2b');
        press('Try 2 cards');
        press('Show all cards');
        expect(screen.getByText('Definition 2b')).toBeTruthy();
        expect(document.activeElement?.textContent).toBe('Try 2 cards');
    });
});

describe('TextbookPage', () => {
    it('describes the book and starts with the first chapter', async () => {
        await openBook();
        expect(document.title).toBe('Quizaroni | Pond Life 2e flashcards');
        expect(screen.getByText('3 chapters · 6 Cards')).toBeTruthy();
        expect(screen.getByText(/Access for free at/)).toBeTruthy();
        expect(
            screen.getByText(
                '3 terms with equations or special formatting are left out.'
            )
        ).toBeTruthy();
        expect(rows()).toEqual([
            '1. Ducks Not started',
            '2. Newts Not started',
            '3. Reeds Not started',
        ]);
        expect(
            screen
                .getByRole('link', { name: 'Start: 1. Ducks' })
                .getAttribute('href')
        ).toBe(`${bookPath}/1`);
        expect(
            screen
                .getByRole('link', { name: 'Add several chapters' })
                .getAttribute('href')
        ).toBe(`${bookPath}/add`);
    });

    it('shows progress, what to go on with and what to review', async () => {
        setLibrary(setFor(1), setFor(2));
        stats = {
            'set-1': { studied: 2, due: 1, lastStudied: '2026-01-01' },
            'set-2': { studied: 1, lastStudied: '2026-01-02' },
        };
        await openBook();
        expect(rows()).toEqual([
            '1. Ducks 2 of 2 cards studied · 1 due',
            '2. Newts 1 of 2 cards studied',
            '3. Reeds Not started',
        ]);
        expect(
            screen.getByRole('link', { name: 'Continue: 2. Newts' })
        ).toBeTruthy();
        expect(
            screen
                .getByRole('link', { name: 'Review 1 due card 1. Ducks' })
                .getAttribute('href')
        ).toBe('/study/set-1/review');
    });

    it('says when cards come back once everything is studied', async () => {
        const nextReview = new Date(Date.now() + 86_400_000).toISOString();
        setLibrary(setFor(1), setFor(2), setFor(3));
        stats = Object.fromEntries(
            [1, 2, 3].map((n) => [
                `set-${n}`,
                { studied: 2, lastStudied: '2026-01-01', nextReview },
            ])
        );
        await openBook();
        expect(
            screen.getByText(
                "You've studied every card. Next review: tomorrow."
            )
        ).toBeTruthy();
        expect(screen.queryByRole('link', { name: /Continue/ })).toBeNull();
    });

    it("doesn't guess at progress before it has loaded", async () => {
        let finish = (_: boolean) => {};
        mocks.loadProgress.mockReturnValue(
            new Promise<boolean>((resolve) => {
                finish = resolve;
            })
        );
        await openBook();
        expect(rows()[0]).toBe('1. Ducks 2 Cards');
        expect(screen.queryByRole('link', { name: /Start/ })).toBeNull();
        await act(async () => finish(true));
        expect(rows()[0]).toBe('1. Ducks Not started');
    });

    it("doesn't show counts read before the progress arrived", async () => {
        setLibrary(setFor(1));
        let finishPull = (_: boolean) => {};
        mocks.loadProgress.mockReturnValue(
            new Promise<boolean>((resolve) => {
                finishPull = resolve;
            })
        );
        await openBook();
        let finishRead = () => {};
        mocks.getStudyStats.mockImplementation(
            () =>
                new Promise((resolve) => {
                    finishRead = () =>
                        resolve(
                            new Map([
                                [
                                    'set-1',
                                    {
                                        studied: 1,
                                        due: 0,
                                        lastStudied: '2026-01-01',
                                        nextReview: null,
                                    },
                                ],
                            ])
                        );
                })
        );
        await act(async () => finishPull(true));
        expect(rows()[0]).toBe('1. Ducks 2 Cards');
        await act(async () => finishRead());
        expect(rows()[0]).toBe('1. Ducks 1 of 2 cards studied');
    });

    it('can try again when the progress cannot be loaded', async () => {
        mocks.loadProgress.mockResolvedValue(false);
        await openBook();
        expect(screen.getByText("Couldn't load your progress.")).toBeTruthy();
        expect(rows()[0]).toBe('1. Ducks 2 Cards');

        mocks.loadProgress.mockResolvedValue(true);
        await act(async () =>
            fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        );
        expect(mocks.markStale).toHaveBeenCalled();
        expect(document.activeElement?.textContent).toBe('Pond Life 2e');
        expect(rows()[0]).toBe('1. Ducks Not started');
    });

    it('says so when the library cannot be loaded', async () => {
        mocks.library.data = undefined;
        mocks.library.isError = true;
        await openBook();
        expect(screen.getByText("Couldn't load your progress.")).toBeTruthy();
        expect(screen.queryByRole('link', { name: /Start/ })).toBeNull();
    });
});

describe('ChapterPage', () => {
    it('shows the cards, the way back and the next chapter', async () => {
        await openChapter(2);
        expect(screen.getByRole('heading', { name: 'Newts' })).toBeTruthy();
        expect(screen.getByText('Chapter 2 · 2 Cards')).toBeTruthy();
        expect(screen.getByText('Definition 2b')).toBeTruthy();
        expect(
            screen
                .getByRole('link', { name: 'Pond Life 2e' })
                .getAttribute('href')
        ).toBe(bookPath);
        expect(
            screen
                .getByRole('link', { name: 'Next: 3. Reeds' })
                .getAttribute('href')
        ).toBe(`${bookPath}/3`);
    });

    it('has no next chapter after the last one', async () => {
        await openChapter(3);
        expect(screen.queryByRole('link', { name: /Next/ })).toBeNull();
    });

    it('makes one set and opens it, however often Study is pressed', async () => {
        await openChapter();
        await pressStudy(2);
        expect(mocks.createSet).toHaveBeenCalledTimes(1);
        const set = mocks.createSet.mock.calls[0]![0] as NewStudyset;
        expect(set).toMatchObject({
            title: 'Pond Life 2e, Ch. 1: Ducks',
            labels: ['Pond Life 2e'],
            credits: [testBook.credit],
            metadata: { textbook: { slug: testBook.slug, chapter: 1 } },
        });
        expect(set.cards).toHaveLength(2);
        expect(where()).toBe(`/study/${set.studysetUUID}/review`);
    });

    it('opens the set studied last without making another', async () => {
        setLibrary(setFor(1, 'old'), setFor(1, 'new'));
        stats = {
            old: { studied: 2, lastStudied: '2026-01-01' },
            new: { studied: 1, lastStudied: '2026-01-02' },
        };
        await openChapter();
        await pressStudy();
        expect(where()).toBe('/study/new/review');
        expect(mocks.createSet).not.toHaveBeenCalled();
    });

    it('waits for the progress to choose between two sets', async () => {
        let finish = (_: boolean) => {};
        mocks.loadProgress.mockReturnValue(
            new Promise<boolean>((resolve) => {
                finish = resolve;
            })
        );
        setLibrary(setFor(1, 'untouched'), setFor(1, 'studied'));
        await openChapter();
        await pressStudy();
        expect(where()).toBe(`${bookPath}/1`);
        stats = { studied: { studied: 1, lastStudied: '2026-01-02' } };
        await act(async () => finish(true));
        expect(where()).toBe('/study/studied/review');
    });

    it('finds a set made on another device since the list was loaded', async () => {
        mocks.refetch.mockResolvedValue({
            data: { studysets: [setFor(1, 'elsewhere')] },
            isSuccess: true,
        });
        await openChapter();
        await pressStudy();
        expect(where()).toBe('/study/elsewhere/review');
        expect(mocks.createSet).not.toHaveBeenCalled();
    });

    it("makes no set when the library can't be checked", async () => {
        mocks.refetch.mockResolvedValue({
            data: mocks.library.data,
            isSuccess: false,
        });
        await openChapter();
        await pressStudy();
        expect(screen.getByRole('alert').textContent).toContain(
            "Couldn't start this chapter."
        );
        expect(mocks.createSet).not.toHaveBeenCalled();
    });

    it('says when the account has too many sets, and reuses the id', async () => {
        mocks.createSet.mockRejectedValueOnce(
            new HttpError(
                413,
                'Too large',
                JSON.stringify({ code: 'SET_LIMIT' })
            )
        );
        await openChapter();
        await pressStudy();
        expect(screen.getByRole('alert').textContent).toContain(
            en.errors.tooManySets
        );
        await pressStudy();
        const ids = mocks.createSet.mock.calls.map(
            ([set]) => (set as NewStudyset).studysetUUID
        );
        expect(ids[1]).toBe(ids[0]);
        expect(where()).toBe(`/study/${ids[0]}/review`);
    });

    it('needs a connection to make a set', async () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        await openChapter();
        await pressStudy();
        expect(screen.getByRole('alert').textContent).toContain(
            "You're offline. Connect to start this chapter."
        );
        expect(mocks.refetch).not.toHaveBeenCalled();
    });

    it('stays where the student went while the set was being made', async () => {
        let finish = () => {};
        mocks.createSet.mockImplementation(
            (set: NewStudyset) =>
                new Promise((resolve) => {
                    finish = () =>
                        resolve({
                            studyset: { studysetUUID: set.studysetUUID },
                        });
                })
        );
        await openChapter();
        await pressStudy();
        fireEvent.click(screen.getByRole('link', { name: 'Pond Life 2e' }));
        await act(async () => finish());
        expect(where()).toBe(bookPath);
    });

    it('copies its link', async () => {
        const writeText = vi.fn(async () => {});
        vi.stubGlobal('navigator', { onLine: true, clipboard: { writeText } });
        await openChapter(2);
        await act(async () =>
            fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
        );
        expect(writeText).toHaveBeenCalledWith(
            `${window.location.origin}${bookPath}/2`
        );
        expect(toast.success).toHaveBeenCalled();
    });

    it.each(['9', 'ducks'])('is not found for chapter %s', async (chapter) => {
        renderAt(`${bookPath}/${chapter}`);
        await vi.waitFor(() =>
            expect(
                screen.queryByRole('link', { name: 'All textbooks' })
            ).toBeNull()
        );
        expect(screen.queryByRole('button', { name: 'Study' })).toBeNull();
    });
});
