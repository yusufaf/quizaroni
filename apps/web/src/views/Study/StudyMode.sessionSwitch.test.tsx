// @vitest-environment jsdom
import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from 'vite-plus/test';
import {
    act,
    render,
    screen,
    waitFor,
    cleanup,
    fireEvent,
} from '@testing-library/react';
import { useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import { notifyCardProgressChanged } from 'state/local/cardProgressChanges';
import { cardProgressRepository } from 'state/local/repositories';
import { newProgress, projectInterval, reviewCard } from 'shared/utilities/srs';
import StudyMode from './StudyMode';
import { ShortcutProvider } from 'shared/keyboard/ShortcutRegistry';
import { useGlobalKeyListener } from 'shared/keyboard/useGlobalKeyListener';

// jsdom has no scrollIntoView.
Element.prototype.scrollIntoView = vi.fn();

const ui = () => (
    <ShortcutProvider>
        <StudyMode />
    </ShortcutProvider>
);

// App mounts the keydown listener that dispatches shortcuts.
const KeyListener = () => {
    useGlobalKeyListener();
    return null;
};
const uiWithKeys = () => (
    <ShortcutProvider>
        <KeyListener />
        <StudyMode />
    </ShortcutProvider>
);

const SET_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SET_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const card = (id: string, term: string) => ({
    cardUUID: id,
    term,
    definition: `${term} def`,
    files: [],
});

const sets: Record<string, any> = {
    [SET_A]: {
        studysetUUID: SET_A,
        title: 'Set A',
        cards: [
            card('a1', 'Alpha one'),
            card('a2', 'Alpha two'),
            card('a3', 'Alpha three'),
        ],
    },
    [SET_B]: {
        studysetUUID: SET_B,
        title: 'Set B',
        cards: [
            card('b1', 'Bravo one'),
            card('b2', 'Bravo two'),
            card('b3', 'Bravo three'),
            card('b4', 'Bravo four'),
        ],
    },
};

let routeParams: { studysetId: string; mode: string } = {
    studysetId: SET_A,
    mode: 'flashcards',
};
let routeSearch = new URLSearchParams();
let dueByStudyset: Record<string, string[]> = {};
// Cards with no progress row, i.e. new to Review (#428). Every other card of
// the set counts as studied.
let unstudiedBySet: Record<string, string[]> = {};
const navigate = vi.hoisted(() => vi.fn());

vi.mock('views/Textbooks/useSetChapter', () => ({
    useNextChapter: (set?: { studysetUUID: string }) =>
        set && { label: `next after ${set.studysetUUID}`, path: '/next' },
}));
vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string) => k,
        i18n: { language: 'en' },
    }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => navigate,
    useParams: () => routeParams,
    useSearchParams: () => [routeSearch, vi.fn()],
    Navigate: () => null,
    Link: ({ children }: { children: React.ReactNode }) => (
        <a href="/">{children}</a>
    ),
    NavLink: ({ children }: { children: React.ReactNode }) => (
        <a href="/">{children}</a>
    ),
}));
vi.mock('state/local/hooks/useClassStudyset', () => ({
    useStudyableSet: (studysetUUID: string) => ({
        data: { studyset: sets[studysetUUID] },
        isLoading: false,
        source: 'owned',
    }),
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: undefined }),
}));
vi.mock('state/local/repositories', () => ({
    cardProgressRepository: {
        getByCard: vi.fn(async () => undefined),
        getReviewState: vi.fn(async (id: string) => {
            const unstudied = new Set(unstudiedBySet[id] ?? []);
            return {
                due: new Set(dueByStudyset[id] ?? []),
                studied: new Set(
                    (sets[id]?.cards ?? [])
                        .map((c: { cardUUID: string }) => c.cardUUID)
                        .filter((cardUUID: string) => !unstudied.has(cardUUID))
                ),
            };
        }),
        addPendingGrade: vi.fn(async () => 1),
        applyPendingGrades: vi.fn(async () => undefined),
    },
}));
vi.mock('components/ImageGallery/ImageGallery', () => ({
    default: () => null,
}));
// endSession() persists gamification to Dexie and syncs it to the API; keep
// both out of jsdom.
vi.mock('state/local/repositories/GamificationRepository', () => ({
    gamificationRepository: {
        getState: vi.fn(async () => undefined),
        saveState: vi.fn(async () => undefined),
        getCustomAchievements: vi.fn(async () => []),
        saveCustomAchievement: vi.fn(async (a) => a),
        deleteCustomAchievement: vi.fn(async () => undefined),
    },
}));
vi.mock('state/local/sync/gamificationSync', () => ({
    pushGamificationToServer: vi.fn(async () => null),
    mergeGamificationFromUser: vi.fn((local) => local),
}));
// Assignment sessions queue answers in Dexie and upload them (#278).
vi.mock('state/local/answerQueue', () => ({
    enqueueAnswer: vi.fn(() => Promise.resolve()),
    completeAnswerSession: vi.fn(() => Promise.resolve()),
    pendingAnswerSessionIds: vi.fn(() => Promise.resolve([])),
}));
// An assignment's study settings (#280): unrestricted, no attempts yet.
vi.mock('state/api/classesAPI', async (importOriginal) => ({
    ...(await importOriginal<typeof import('state/api/classesAPI')>()),
    useStudyAssignment: () => ({
        data: {
            settings: {
                modes: [
                    'flashcards',
                    'multiple-choice',
                    'matching',
                    'type-write',
                ],
                shuffle: false,
                timePerCard: null,
                maxAttempts: null,
                hideResults: false,
                targetAccuracy: null,
            },
            attemptsByViewer: 0,
            attemptSessionIds: [],
        },
        isFetchedAfterMount: true,
        isError: false,
    }),
}));
vi.mock('state/local/hooks/usePendingAnswerSessionIds', () => ({
    usePendingAnswerSessionIds: () => ({ data: [], isFetchedAfterMount: true }),
}));
vi.mock('state/local/sync/answerSync', () => ({
    flushPendingAnswers: vi.fn(() => Promise.resolve()),
    syncPendingAnswers: vi.fn(() => Promise.resolve()),
}));
vi.mock('shared/utilities/confetti', () => ({ fireConfetti: vi.fn() }));

describe('StudyMode session switching', () => {
    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        unstudiedBySet = {};
        routeSearch = new URLSearchParams();
    });

    it('opening set B while a set A flashcards session is active shows set B', async () => {
        routeParams = { studysetId: SET_A, mode: 'flashcards' };
        const { unmount } = render(ui());
        await screen.findByText('Alpha one');
        useStudySessionStore.getState().updateCurrentCard(1);
        await screen.findByText('Alpha two');
        unmount();

        routeParams = { studysetId: SET_B, mode: 'flashcards' };
        render(ui());
        await waitFor(() =>
            expect(
                useStudySessionStore.getState().activeSession?.studysetUUID
            ).toBe(SET_B)
        );
        expect(await screen.findByText('Bravo one')).toBeTruthy();
    });

    it('reopening the same set and mode resumes its session', async () => {
        routeParams = { studysetId: SET_A, mode: 'flashcards' };
        const { unmount } = render(ui());
        await screen.findByText('Alpha one');
        useStudySessionStore.getState().updateCurrentCard(1);
        await screen.findByText('Alpha two');
        const session = useStudySessionStore.getState().activeSession;
        unmount();

        render(ui());
        expect(await screen.findByText('Alpha two')).toBeTruthy();
        expect(useStudySessionStore.getState().activeSession).toEqual({
            ...session,
            startTime: expect.any(String),
        });
    });

    it("opening review for set B while a set A flashcards session is active shows B's due cards", async () => {
        dueByStudyset = { [SET_B]: ['b2'] };
        routeParams = { studysetId: SET_A, mode: 'flashcards' };
        const { unmount } = render(ui());
        await screen.findByText('Alpha one');
        unmount();

        routeParams = { studysetId: SET_B, mode: 'review' };
        render(ui());
        expect(await screen.findByText('Bravo two')).toBeTruthy();
        expect(useStudySessionStore.getState().activeSession?.mode).toBe(
            'review'
        );
    });

    it('switching from flashcards to review on the same set starts a review session', async () => {
        dueByStudyset = { [SET_A]: ['a3'] };
        routeParams = { studysetId: SET_A, mode: 'flashcards' };
        const { rerender } = render(ui());
        await screen.findByText('Alpha one');

        routeParams = { studysetId: SET_A, mode: 'review' };
        rerender(ui());
        expect(await screen.findByText('Alpha three')).toBeTruthy();
        expect(useStudySessionStore.getState().activeSession?.mode).toBe(
            'review'
        );
    });

    it('toggling audio in review mode keeps the review session', async () => {
        dueByStudyset = { [SET_A]: ['a3'] };
        routeParams = { studysetId: SET_A, mode: 'review' };
        render(ui());
        await screen.findByText('Alpha three');

        // Both controls expose the same name and reflect the same setting.
        const audioButtons = (pressed: boolean) =>
            screen.getAllByRole('button', { name: 'header.audio', pressed });
        const disabled = audioButtons(false);
        expect(disabled).toHaveLength(2);
        fireEvent.click(disabled[0]!);
        const enabled = audioButtons(true);
        expect(enabled).toHaveLength(2);

        const session = useStudySessionStore.getState().activeSession;
        expect(session?.mode).toBe('review');
        expect(session?.settings.audioEnabled).toBe(true);
        expect(session?.cards.map((c) => c.cardUUID)).toEqual(['a3']);

        fireEvent.click(enabled[1]!);
        expect(audioButtons(false)).toHaveLength(2);
    });

    it.each(['multiple-choice', 'matching', 'type-write'])(
        'opening %s for set B while a set A flashcards session is active starts a session for B in that mode',
        async (mode) => {
            useStudySessionStore.getState().startSession({
                studysetUUID: SET_A,
                mode: 'flashcards',
                cards: sets[SET_A].cards,
                settings: { ...DEFAULT_STUDY_SETTINGS, autoAdvance: false },
            });

            routeParams = { studysetId: SET_B, mode };
            render(ui());
            await waitFor(() => {
                const session = useStudySessionStore.getState().activeSession;
                expect(session?.studysetUUID).toBe(SET_B);
                expect(session?.mode).toBe(mode);
            });
        }
    );
});

describe('reviews arriving from another device (#614)', () => {
    afterEach(() => {
        vi.mocked(cardProgressRepository.getByCard).mockImplementation(
            async () => undefined
        );
    });

    it('updates the interval labels and keeps the open session', async () => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        dueByStudyset = { [SET_B]: ['b1', 'b2'] };
        unstudiedBySet = {};
        routeSearch = new URLSearchParams();
        routeParams = { studysetId: SET_B, mode: 'review' };
        render(ui());
        fireEvent.click(await screen.findByText('Bravo one'));
        const good = screen.getByRole('button', { name: /ratings.good/ });
        const session = useStudySessionStore.getState().activeSession;

        let progress = newProgress('b1');
        for (const day of [1, 5, 20]) {
            progress = reviewCard(
                progress,
                'good',
                new Date(Date.UTC(2026, 0, day))
            );
        }
        const label = `${projectInterval(progress, 'good')}d`;
        expect(good.textContent).not.toContain(label);
        vi.mocked(cardProgressRepository.getByCard).mockImplementation(
            async () => ({
                ...progress,
                studysetUUID: SET_B,
                _syncStatus: 'synced',
                _lastModified: 0,
            })
        );
        // The due list no longer holds the card.
        dueByStudyset = { [SET_B]: ['b2'] };
        act(() => notifyCardProgressChanged());

        await waitFor(() => expect(good.textContent).toContain(label));
        expect(useStudySessionStore.getState().activeSession).toBe(session);
        expect(screen.getByText('Bravo one')).toBeTruthy();
    });
});

describe('StudyMode pending timers (#243)', () => {
    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        unstudiedBySet = {};
        // Only timeouts: RTL and Matching's clock interval stay real.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const startOn = (mode: string, currentCardIndex: number) => {
        useStudySessionStore.getState().startSession({
            studysetUUID: SET_A,
            mode,
            cards: sets[SET_A].cards,
            settings: { ...DEFAULT_STUDY_SETTINGS, autoAdvance: true },
            currentCardIndex,
        } as any);
        routeParams = { studysetId: SET_A, mode };
    };

    const totalSessions = () =>
        useStudySessionStore.getState().statistics.totalSessions;

    // Unmounts the first view, opens the next route, then lets the first
    // view's timer come due.
    const switchAndWait = (
        unmount: () => void,
        next: { studysetId: string; mode: string },
        delay: number
    ) => {
        unmount();
        routeParams = next;
        render(ui());
        const fresh = useStudySessionStore.getState().activeSession;
        const sessionsBefore = totalSessions();
        act(() => {
            vi.advanceTimersByTime(delay);
        });
        return { fresh, sessionsBefore };
    };

    const expectUntouched = (fresh: unknown, sessionsBefore: number) => {
        expect(useStudySessionStore.getState().activeSession).toBe(fresh);
        expect(totalSessions()).toBe(sessionsBefore);
    };

    const gradeLastFlashcard = async () => {
        startOn('flashcards', 2);
        const view = render(ui());
        await act(async () => {});
        fireEvent.click(screen.getByText('Alpha three'));
        await act(async () => {});
        fireEvent.click(screen.getByRole('button', { name: /ratings.good/ }));
        return view;
    };

    it('multiple-choice: answering the last card then opening flashcards leaves the new session alone', () => {
        startOn('multiple-choice', 2);
        const { unmount } = render(ui());
        fireEvent.click(screen.getByText('Alpha three def'));
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );

        const { fresh, sessionsBefore } = switchAndWait(
            unmount,
            { studysetId: SET_A, mode: 'flashcards' },
            2000
        );
        expectUntouched(fresh, sessionsBefore);
    });

    it('multiple-choice: answering a middle card then opening another set keeps its card index', () => {
        startOn('multiple-choice', 0);
        const { unmount } = render(ui());
        fireEvent.click(screen.getByText('Alpha one def'));
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );

        const { fresh, sessionsBefore } = switchAndWait(
            unmount,
            { studysetId: SET_B, mode: 'flashcards' },
            2000
        );
        expectUntouched(fresh, sessionsBefore);
        expect(
            useStudySessionStore.getState().activeSession?.currentCardIndex
        ).toBe(0);
    });

    it('type-write: answering the last card then opening another set leaves the new session alone', () => {
        startOn('type-write', 2);
        const { unmount } = render(ui());
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'Alpha three def' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );

        const { fresh, sessionsBefore } = switchAndWait(
            unmount,
            { studysetId: SET_B, mode: 'flashcards' },
            2500
        );
        expectUntouched(fresh, sessionsBefore);
    });

    it('flashcards: grading the last card then opening multiple choice leaves the new session alone', async () => {
        const { unmount } = await gradeLastFlashcard();

        const { fresh, sessionsBefore } = switchAndWait(
            unmount,
            { studysetId: SET_A, mode: 'multiple-choice' },
            500
        );
        expectUntouched(fresh, sessionsBefore);
    });

    it('matching: finishing the game then opening flashcards leaves the new session alone', () => {
        startOn('matching', 0);
        const { unmount } = render(ui());
        for (const term of ['Alpha one', 'Alpha two', 'Alpha three']) {
            fireEvent.click(screen.getByText(term));
            fireEvent.click(screen.getByText(`${term} def`));
        }

        const { fresh, sessionsBefore } = switchAndWait(
            unmount,
            { studysetId: SET_A, mode: 'flashcards' },
            1000
        );
        expectUntouched(fresh, sessionsBefore);
    });

    it("type-write: pressing Enter on the last card's feedback doesn't let the timer end the next session", () => {
        startOn('type-write', 2);
        render(uiWithKeys());
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'Alpha three def' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );
        const sessionsBeforeEnter = totalSessions();
        fireEvent.keyDown(document.body, { key: 'Enter' });

        const fresh = useStudySessionStore.getState().activeSession;
        const sessionsAfterEnd = totalSessions();
        expect(sessionsAfterEnd).toBe(sessionsBeforeEnter + 1);
        act(() => {
            vi.advanceTimersByTime(2500);
        });
        expectUntouched(fresh, sessionsAfterEnd);
    });

    it("flashcards: finishing manually right after grading the last card doesn't end the next session", async () => {
        await gradeLastFlashcard();
        const sessionsBeforeFinish = totalSessions();
        fireEvent.click(screen.getByRole('button', { name: 'actions.finish' }));

        const fresh = useStudySessionStore.getState().activeSession;
        const sessionsAfterEnd = totalSessions();
        expect(sessionsAfterEnd).toBe(sessionsBeforeFinish + 1);
        act(() => {
            vi.advanceTimersByTime(500);
        });
        expectUntouched(fresh, sessionsAfterEnd);
    });

    // Toggling audio applies to the running session (#425): the answer, the
    // position and the pending timer all stay.
    const toggleAudio = () => {
        const before = useStudySessionStore.getState().activeSession!;
        fireEvent.click(
            screen.getAllByRole('button', { name: 'header.audio' })[0]!
        );
        const after = useStudySessionStore.getState().activeSession!;
        expect(after.settings.audioEnabled).toBe(true);
        expect(after.sessionId).toBe(before.sessionId);
        expect(after.currentCardIndex).toBe(before.currentCardIndex);
        expect(after.answers).toEqual(before.answers);
    };

    it('multiple-choice: toggling audio after answering card 0 keeps the answer and advances', () => {
        startOn('multiple-choice', 0);
        render(ui());
        fireEvent.click(screen.getByText('Alpha one def'));
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );

        toggleAudio();
        expect(
            screen.queryByRole('button', { name: 'actions.submitAnswer' })
        ).toBeNull();

        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(
            useStudySessionStore.getState().activeSession?.currentCardIndex
        ).toBe(1);
        expect(
            screen.queryByRole('button', { name: 'actions.submitAnswer' })
        ).not.toBeNull();
    });

    it('multiple-choice: toggling audio after answering the last card still ends the session', () => {
        startOn('multiple-choice', 2);
        render(ui());
        fireEvent.click(screen.getByText('Alpha three def'));
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );

        const sessionsBefore = totalSessions();
        toggleAudio();
        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(totalSessions()).toBe(sessionsBefore + 1);
    });

    it('type-write: toggling audio after answering the last card still ends the session', () => {
        startOn('type-write', 2);
        render(ui());
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'Alpha three def' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );

        const sessionsBefore = totalSessions();
        toggleAudio();
        expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe(
            'Alpha three def'
        );
        act(() => {
            vi.advanceTimersByTime(2500);
        });
        expect(totalSessions()).toBe(sessionsBefore + 1);
    });

    it('flashcards: toggling audio after grading the last card still ends the session', async () => {
        await gradeLastFlashcard();

        const sessionsBefore = totalSessions();
        toggleAudio();
        act(() => {
            vi.advanceTimersByTime(500);
        });
        expect(totalSessions()).toBe(sessionsBefore + 1);
    });

    it('matching: toggling audio after finishing the game still ends the session', () => {
        startOn('matching', 0);
        render(ui());
        for (const term of ['Alpha one', 'Alpha two', 'Alpha three']) {
            fireEvent.click(screen.getByText(term));
            fireEvent.click(screen.getByText(`${term} def`));
        }

        const sessionsBefore = totalSessions();
        toggleAudio();
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(totalSessions()).toBe(sessionsBefore + 1);
    });
});

describe('StudyMode shuffle setting (#393)', () => {
    // With Math.random fixed at 0, Fisher-Yates turns [a1, a2, a3] into
    // [a2, a3, a1].
    const SHUFFLED = ['a2', 'a3', 'a1'];
    // Switching Shuffle on mid-session keeps the current card (a1) and
    // shuffles the rest: [a2, a3] becomes [a3, a2].
    const RESHUFFLED = ['a1', 'a3', 'a2'];

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = { [SET_A]: ['a1', 'a2', 'a3'] };
        unstudiedBySet = {};
        routeSearch = new URLSearchParams();
        vi.spyOn(Math, 'random').mockReturnValue(0);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const session = () => useStudySessionStore.getState().activeSession;
    const order = () => session()?.cards.map((c) => c.cardUUID);
    const termTiles = () =>
        screen
            .getAllByText(/^Alpha (one|two|three)$/)
            .map((e) => e.textContent);

    const saveSettings = (toggleShuffle: boolean) => {
        fireEvent.click(
            screen.getAllByRole('button', { name: 'header.settings' })[0]!
        );
        if (toggleShuffle) {
            fireEvent.click(screen.getByLabelText('settings.shuffleCards'));
        }
        fireEvent.click(
            screen.getByRole('button', { name: 'settings.saveSettings' })
        );
    };

    const renderMode = async (mode: string) => {
        routeParams = { studysetId: SET_A, mode };
        render(ui());
        await waitFor(() => expect(session()?.mode).toBe(mode));
    };

    it.each([
        'flashcards',
        'review',
        'multiple-choice',
        'matching',
        'type-write',
    ])(
        '%s: saving with Shuffle on shuffles the cards after the current one',
        async (mode) => {
            await renderMode(mode);
            const { sessionId } = session()!;
            saveSettings(true);

            expect(session()?.mode).toBe(mode);
            expect(session()?.sessionId).toBe(sessionId);
            expect(session()?.settings.shuffleCards).toBe(true);
            expect(order()).toEqual(RESHUFFLED);
        }
    );

    it('matching: switching Shuffle on reorders the term tiles', async () => {
        await renderMode('matching');
        expect(termTiles()).toEqual(['Alpha one', 'Alpha two', 'Alpha three']);

        saveSettings(true);

        expect(termTiles()).toEqual(['Alpha one', 'Alpha three', 'Alpha two']);
    });

    it('saving with Shuffle off keeps set order', async () => {
        await renderMode('flashcards');
        saveSettings(false);

        expect(session()?.settings.shuffleCards).toBe(false);
        expect(order()).toEqual(['a1', 'a2', 'a3']);
    });

    describe('Study again (fake timers)', () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        const startShuffledOn = (mode: string, currentCardIndex: number) => {
            useStudySessionStore.getState().startSession({
                studysetUUID: SET_A,
                mode,
                cards: sets[SET_A].cards,
                settings: { ...DEFAULT_STUDY_SETTINGS, shuffleCards: true },
                currentCardIndex,
            } as any);
            routeParams = { studysetId: SET_A, mode };
        };

        it('multiple-choice: Study again keeps Shuffle on', () => {
            startShuffledOn('multiple-choice', 2);
            expect(order()).toEqual(SHUFFLED);
            render(ui());

            fireEvent.click(screen.getByText('Alpha one def'));
            fireEvent.click(
                screen.getByRole('button', { name: 'actions.submitAnswer' })
            );
            act(() => {
                vi.advanceTimersByTime(2000);
            });
            fireEvent.click(
                screen.getByRole('button', { name: 'results.studyAgain' })
            );

            expect(session()?.settings.shuffleCards).toBe(true);
            expect(order()).toEqual(SHUFFLED);
            expect(session()?.currentCardIndex).toBe(0);
        });

        it('multiple-choice: a finished session and Study again count as two starts (#582)', () => {
            const track = vi.fn();
            vi.stubGlobal('umami', { track });
            try {
                startShuffledOn('multiple-choice', 2);
                render(ui());

                fireEvent.click(screen.getByText('Alpha one def'));
                fireEvent.click(
                    screen.getByRole('button', { name: 'actions.submitAnswer' })
                );
                act(() => {
                    vi.advanceTimersByTime(2000);
                });
                expect(track).toHaveBeenCalledTimes(1);

                fireEvent.click(
                    screen.getByRole('button', { name: 'results.studyAgain' })
                );
                expect(track).toHaveBeenCalledTimes(1);

                const first = session()!.cards[0]!;
                fireEvent.click(screen.getByText(`${first.term} def`));
                fireEvent.click(
                    screen.getByRole('button', { name: 'actions.submitAnswer' })
                );
                expect(track.mock.calls).toEqual([
                    [
                        'study-started',
                        { mode: 'multiple-choice', guest: false },
                    ],
                    [
                        'study-started',
                        { mode: 'multiple-choice', guest: false },
                    ],
                ]);
            } finally {
                vi.unstubAllGlobals();
            }
        });

        it('matching: Study again keeps Shuffle on and the shuffled tile order', () => {
            startShuffledOn('matching', 0);
            render(ui());
            for (const term of ['Alpha one', 'Alpha two', 'Alpha three']) {
                fireEvent.click(screen.getByText(term));
                fireEvent.click(screen.getByText(`${term} def`));
            }
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            fireEvent.click(
                screen.getByRole('button', { name: 'results.studyAgain' })
            );

            expect(session()?.settings.shuffleCards).toBe(true);
            expect(order()).toEqual(SHUFFLED);
            expect(termTiles()).toEqual([
                'Alpha two',
                'Alpha three',
                'Alpha one',
            ]);
        });
    });
});

describe('StudyMode assignment sessions', () => {
    const ASSIGNMENT = '33333333-3333-4333-8333-333333333333';
    const open = (mode: string, search = '') => {
        routeParams = { studysetId: SET_A, mode };
        routeSearch = new URLSearchParams(search);
        return render(ui());
    };
    const active = () => useStudySessionStore.getState().activeSession;

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        unstudiedBySet = {};
    });

    it.each(['flashcards', 'multiple-choice', 'matching', 'type-write'])(
        '%s opened from an assignment tags the session',
        async (mode) => {
            open(mode, `assignment=${ASSIGNMENT}`);
            await waitFor(() => expect(active()?.mode).toBe(mode));
            expect(active()?.assignmentId).toBe(ASSIGNMENT);
        }
    );

    it('ignores an assignment param that is not a UUID', async () => {
        open('flashcards', 'assignment=junk');
        await waitFor(() => expect(active()).not.toBeNull());
        expect(active()?.assignmentId).toBeUndefined();
    });

    it('an assignment never resumes a personal session, or the reverse', async () => {
        const personal = open('flashcards');
        await screen.findByText('Alpha one');
        const personalSession = active();
        expect(personalSession?.assignmentId).toBeUndefined();
        personal.unmount();

        const tagged = open('flashcards', `assignment=${ASSIGNMENT}`);
        await waitFor(() => expect(active()?.assignmentId).toBe(ASSIGNMENT));
        expect(active()?.startTime).toBeDefined();
        expect(active()).not.toBe(personalSession);
        tagged.unmount();

        open('flashcards');
        await waitFor(() => expect(active()?.assignmentId).toBeUndefined());
    });

    it('the session result carries the assignment ID', async () => {
        open('flashcards', `assignment=${ASSIGNMENT}`);
        await waitFor(() => expect(active()?.assignmentId).toBe(ASSIGNMENT));
        let result: ReturnType<
            ReturnType<typeof useStudySessionStore.getState>['endSession']
        > = null;
        act(() => {
            result = useStudySessionStore.getState().endSession();
        });
        expect(result).toMatchObject({ assignmentId: ASSIGNMENT });
    });
});

describe('StudyMode resuming after the set changes (#244)', () => {
    const original = sets[SET_A];
    const editSetA = (cards: ReturnType<typeof card>[]) => {
        sets[SET_A] = { ...sets[SET_A], cards };
    };
    const open = (mode: string) => {
        routeParams = { studysetId: SET_A, mode };
        return render(ui());
    };
    const active = () => useStudySessionStore.getState().activeSession;

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        unstudiedBySet = {};
        routeSearch = new URLSearchParams();
    });

    afterEach(() => {
        sets[SET_A] = original;
    });

    it('flashcards: deleting and renaming cards between visits starts a new session', async () => {
        const first = open('flashcards');
        await screen.findByText('Alpha one');
        act(() => useStudySessionStore.getState().updateCurrentCard(1));
        await screen.findByText('Alpha two');
        const { sessionId } = active()!;
        first.unmount();

        editSetA([card('a1', 'Alpha one edited'), card('a2', 'Alpha two')]);
        open('flashcards');

        expect(await screen.findByText('Alpha one edited')).toBeTruthy();
        expect(active()?.cards.map((c) => c.cardUUID)).toEqual(['a1', 'a2']);
        expect(active()?.sessionId).not.toBe(sessionId);
        expect(active()?.currentCardIndex).toBe(0);
    });

    it('flashcards: a content-only edit resumes at the same card with the new text', async () => {
        const first = open('flashcards');
        await screen.findByText('Alpha one');
        act(() => useStudySessionStore.getState().updateCurrentCard(1));
        await screen.findByText('Alpha two');
        const { sessionId } = active()!;
        first.unmount();

        const [a1, , a3] = original.cards;
        editSetA([a1, card('a2', 'Alpha two edited'), a3]);
        open('flashcards');

        expect(await screen.findByText('Alpha two edited')).toBeTruthy();
        expect(active()?.sessionId).toBe(sessionId);
        expect(active()?.currentCardIndex).toBe(1);
    });

    it.each(['multiple-choice', 'type-write', 'matching'])(
        '%s: a content-only edit shows the new term on resume',
        async (mode) => {
            const first = open(mode);
            await waitFor(() => expect(active()?.mode).toBe(mode));
            const { sessionId } = active()!;
            first.unmount();

            const [, a2, a3] = original.cards;
            editSetA([card('a1', 'Alpha one edited'), a2, a3]);
            open(mode);

            expect(await screen.findByText('Alpha one edited')).toBeTruthy();
            expect(active()?.sessionId).toBe(sessionId);
            expect(screen.queryByText('Alpha one')).toBeNull();
        }
    );

    it('multiple-choice: an edited distractor shows its new definition on resume', async () => {
        const first = open('multiple-choice');
        await screen.findByText('Alpha two def');
        const { sessionId } = active()!;
        first.unmount();

        const [a1, , a3] = original.cards;
        editSetA([
            a1,
            { ...card('a2', 'Alpha two'), definition: 'Alpha two edited def' },
            a3,
        ]);
        open('multiple-choice');

        expect(await screen.findByText('Alpha two edited def')).toBeTruthy();
        expect(screen.queryByText('Alpha two def')).toBeNull();
        expect(active()?.sessionId).toBe(sessionId);
    });

    it('review: a card that is no longer due is dropped on resume', async () => {
        dueByStudyset = { [SET_A]: ['a1', 'a2'] };
        const first = open('review');
        await screen.findByText('Alpha one');
        const { sessionId } = active()!;
        first.unmount();

        dueByStudyset = { [SET_A]: ['a2'] };
        open('review');

        expect(await screen.findByText('Alpha two')).toBeTruthy();
        await waitFor(() =>
            expect(active()?.cards.map((c) => c.cardUUID)).toEqual(['a2'])
        );
        expect(active()?.sessionId).not.toBe(sessionId);
    });

    it('review: cards graded this session stay resumed after they stop being due', async () => {
        dueByStudyset = { [SET_A]: ['a1', 'a2'] };
        const first = open('review');
        await screen.findByText('Alpha one');
        act(() => {
            const store = useStudySessionStore.getState();
            store.recordAnswer({
                cardUUID: 'a1',
                correct: true,
                timeSpent: 1,
                hintsUsed: 0,
            });
            store.updateCurrentCard(1);
        });
        const { sessionId } = active()!;
        first.unmount();

        dueByStudyset = { [SET_A]: ['a2'] };
        open('review');

        expect(await screen.findByText('Alpha two')).toBeTruthy();
        expect(active()?.sessionId).toBe(sessionId);
        expect(active()?.currentCardIndex).toBe(1);
    });

    it('review: a card that became due meanwhile waits for the next session', async () => {
        dueByStudyset = { [SET_A]: ['a1', 'a2'] };
        const first = open('review');
        await screen.findByText('Alpha one');
        const { sessionId } = active()!;
        first.unmount();

        dueByStudyset = { [SET_A]: ['a1', 'a2', 'a3'] };
        open('review');

        expect(await screen.findByText('Alpha one')).toBeTruthy();
        expect(active()?.sessionId).toBe(sessionId);
        expect(active()?.cards.map((c) => c.cardUUID)).toEqual(['a1', 'a2']);
    });

    it('review: leaving after the last answer starts the next session', async () => {
        dueByStudyset = { [SET_A]: ['a1'] };
        const first = open('review');
        await screen.findByText('Alpha one');
        const { sessionId } = active()!;
        act(() =>
            useStudySessionStore.getState().recordAnswer({
                cardUUID: 'a1',
                correct: true,
                timeSpent: 1,
                hintsUsed: 0,
            })
        );
        first.unmount();

        dueByStudyset = { [SET_A]: ['a2'] };
        open('review');

        expect(await screen.findByText('Alpha two')).toBeTruthy();
        expect(active()?.sessionId).not.toBe(sessionId);
    });

    it('review: a finished session does not come back when its cards are due again', async () => {
        dueByStudyset = { [SET_A]: ['a1'] };
        const first = open('review');
        await screen.findByText('Alpha one');
        const { sessionId } = active()!;
        act(() =>
            useStudySessionStore.getState().recordAnswer({
                cardUUID: 'a1',
                correct: true,
                timeSpent: 1,
                hintsUsed: 0,
            })
        );
        first.unmount();

        open('review');

        await waitFor(() => expect(active()?.answers).toEqual([]));
        expect(active()?.sessionId).not.toBe(sessionId);
    });

    it.each(['flashcards', 'multiple-choice', 'type-write', 'matching'])(
        '%s: time away from a session with no answers does not count',
        async (mode) => {
            const first = open(mode);
            await waitFor(() => expect(active()).not.toBeNull());
            const session = active()!;
            first.unmount();
            useStudySessionStore.setState({
                activeSession: {
                    ...session,
                    startTime: '2020-01-01T00:00:00.000Z',
                },
            });

            open(mode);

            expect(active()?.sessionId).toBe(session.sessionId);
            expect(Date.now() - Date.parse(active()!.startTime)).toBeLessThan(
                60_000
            );
        }
    );

    it('review: nothing due any more clears the resumed session', async () => {
        dueByStudyset = { [SET_A]: ['a1'] };
        const first = open('review');
        await screen.findByText('Alpha one');
        first.unmount();

        dueByStudyset = { [SET_A]: [] };
        open('review');

        expect(await screen.findByText('review.caughtUp')).toBeTruthy();
        expect(screen.getByText(`next after ${SET_A}`)).toBeTruthy();
        await waitFor(() => expect(active()).toBeNull());
    });

    it('review: a resumed session stays hidden until the due list loads', async () => {
        dueByStudyset = { [SET_A]: ['a1', 'a2'] };
        const first = open('review');
        await screen.findByText('Alpha one');
        first.unmount();

        let release!: () => void;
        vi.mocked(cardProgressRepository).getReviewState.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    release = () =>
                        resolve({
                            due: new Set(['a2']),
                            studied: new Set(['a1', 'a2', 'a3']),
                            upcoming: new Map(),
                        });
                })
        );
        open('review');

        expect(screen.getByLabelText('loading')).toBeTruthy();
        expect(screen.queryByText('Alpha one')).toBeNull();

        await act(async () => release());
        expect(await screen.findByText('Alpha two')).toBeTruthy();
        expect(active()?.cards.map((c) => c.cardUUID)).toEqual(['a2']);
    });

    it('review: a due list that fails to load shows an error, not a spinner', async () => {
        dueByStudyset = { [SET_A]: ['a1'] };
        const first = open('review');
        await screen.findByText('Alpha one');
        first.unmount();

        vi.mocked(cardProgressRepository).getReviewState.mockRejectedValueOnce(
            new Error('blocked')
        );
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            open('review');

            expect(
                await screen.findByText('unavailable.failed.title')
            ).toBeTruthy();
            expect(screen.queryByText('Alpha one')).toBeNull();
            expect(logged).toHaveBeenCalled();
        } finally {
            logged.mockRestore();
        }
    });
});

describe('review new cards (#428)', () => {
    const open = (studysetId = SET_B) => {
        routeParams = { studysetId, mode: 'review' };
        return render(ui());
    };
    const active = () => useStudySessionStore.getState().activeSession;
    const sessionIds = () => active()?.cards.map((c) => c.cardUUID);
    const limit = (newCardsPerSession: number) =>
        useStudySettingsStore.setState({
            byMode: { review: { newCardsPerSession } },
        });

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        unstudiedBySet = {};
        routeSearch = new URLSearchParams();
    });

    it('a brand-new set studies new cards up to the limit, in set order', async () => {
        limit(2);
        unstudiedBySet = { [SET_B]: ['b1', 'b2', 'b3', 'b4'] };
        open();

        expect(await screen.findByText('Bravo one')).toBeTruthy();
        expect(sessionIds()).toEqual(['b1', 'b2']);
        expect(active()?.newCardUUIDs).toEqual(['b1', 'b2']);
    });

    it('due cards come before new cards', async () => {
        dueByStudyset = { [SET_B]: ['b3'] };
        unstudiedBySet = { [SET_B]: ['b1', 'b2'] };
        open();

        expect(await screen.findByText('Bravo three')).toBeTruthy();
        expect(sessionIds()).toEqual(['b3', 'b1', 'b2']);
    });

    it('shuffle keeps due cards ahead of new ones', async () => {
        useStudySettingsStore.setState({
            byMode: { review: { shuffleCards: true } },
        });
        dueByStudyset = { [SET_B]: ['b3', 'b4'] };
        unstudiedBySet = { [SET_B]: ['b1', 'b2'] };
        open();

        await waitFor(() => expect(sessionIds()).toHaveLength(4));
        expect(sessionIds()!.slice(0, 2).sort()).toEqual(['b3', 'b4']);
        expect(sessionIds()!.slice(2).sort()).toEqual(['b1', 'b2']);
    });

    it('nothing due but new cards left starts a session, not caught up', async () => {
        unstudiedBySet = { [SET_A]: ['a1'] };
        open(SET_A);

        expect(await screen.findByText('Alpha one')).toBeTruthy();
        expect(sessionIds()).toEqual(['a1']);
        expect(screen.queryByText('review.caughtUp')).toBeNull();
    });

    it('a resumed session keeps its new cards after one is graded', async () => {
        limit(2);
        unstudiedBySet = { [SET_B]: ['b1', 'b2', 'b3', 'b4'] };
        const first = open();
        await screen.findByText('Bravo one');
        act(() => {
            const store = useStudySessionStore.getState();
            store.recordAnswer({
                cardUUID: 'b1',
                correct: true,
                timeSpent: 1,
                hintsUsed: 0,
            });
            store.updateCurrentCard(1);
        });
        const { sessionId } = active()!;
        first.unmount();

        unstudiedBySet = { [SET_B]: ['b2', 'b3', 'b4'] };
        open();

        expect(await screen.findByText('Bravo two')).toBeTruthy();
        expect(active()?.sessionId).toBe(sessionId);
        expect(sessionIds()).toEqual(['b1', 'b2']);
        expect(active()?.currentCardIndex).toBe(1);
    });

    // A resumed session whose new cards were studied elsewhere, e.g. graded
    // in another mode.
    describe('a session whose new cards were all studied', () => {
        const startStale = async () => {
            limit(2);
            unstudiedBySet = { [SET_B]: ['b1', 'b2', 'b3', 'b4'] };
            const first = open();
            await screen.findByText('Bravo one');
            const { sessionId } = active()!;
            first.unmount();
            return sessionId;
        };

        it('restarts with the next new cards', async () => {
            const sessionId = await startStale();
            unstudiedBySet = { [SET_B]: ['b3', 'b4'] };
            open();

            expect(await screen.findByText('Bravo three')).toBeTruthy();
            await waitFor(() => expect(sessionIds()).toEqual(['b3', 'b4']));
            expect(active()?.sessionId).not.toBe(sessionId);
        });

        it('shows caught up when nothing is due and no new cards are left', async () => {
            await startStale();
            unstudiedBySet = { [SET_B]: [] };
            open();

            expect(await screen.findByText('review.caughtUp')).toBeTruthy();
            await waitFor(() => expect(active()).toBeNull());
        });

        it('restarts with them and the next new ones once they are due', async () => {
            const sessionId = await startStale();
            dueByStudyset = { [SET_B]: ['b1', 'b2'] };
            unstudiedBySet = { [SET_B]: ['b3', 'b4'] };
            open();

            await waitFor(() =>
                expect(sessionIds()).toEqual(['b1', 'b2', 'b3', 'b4'])
            );
            expect(active()?.sessionId).not.toBe(sessionId);
            expect(active()?.newCardUUIDs).toEqual(['b3', 'b4']);
        });
    });
});

describe('review session size', () => {
    const SET_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const ids = Array.from({ length: 45 }, (_, i) => `c${i + 1}`);
    const active = () => useStudySessionStore.getState().activeSession;
    const open = () => {
        routeParams = { studysetId: SET_C, mode: 'review' };
        return render(ui());
    };

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        sets[SET_C] = {
            studysetUUID: SET_C,
            title: 'Set C',
            cards: ids.map((id) => card(id, `Term ${id}`)),
        };
        // Most overdue first, as the repository lists them.
        dueByStudyset = { [SET_C]: [...ids].reverse() };
        unstudiedBySet = {};
        routeSearch = new URLSearchParams();
    });

    afterEach(() => {
        delete sets[SET_C];
    });

    it('holds the 40 most overdue cards of a long queue', async () => {
        open();
        expect(await screen.findByText('Term c45')).toBeTruthy();
        expect(active()?.cards.map((c) => c.cardUUID)).toEqual(
            [...ids].reverse().slice(0, 40)
        );
        expect(active()?.newCardUUIDs).toEqual([]);
    });

    it('picks the 40 before shuffling them', async () => {
        useStudySettingsStore.setState({
            byMode: { review: { shuffleCards: true } },
        });
        open();
        await waitFor(() => expect(active()?.cards).toHaveLength(40));
        expect(new Set(active()!.cards.map((c) => c.cardUUID))).toEqual(
            new Set([...ids].reverse().slice(0, 40))
        );
    });

    it('puts the most overdue first again when Shuffle is turned off', async () => {
        open();
        await screen.findByText('Term c45');
        const order = active()!.cards.map((c) => c.cardUUID);
        const toggle = async () => {
            fireEvent.click(screen.getByLabelText('header.settings'));
            fireEvent.click(
                await screen.findByLabelText('settings.shuffleCards')
            );
            fireEvent.click(screen.getByText('settings.saveSettings'));
        };
        await toggle();
        await waitFor(() => expect(active()?.settings.shuffleCards).toBe(true));
        await toggle();
        await waitFor(() =>
            expect(active()?.settings.shuffleCards).toBe(false)
        );
        expect(active()!.cards.map((c) => c.cardUUID)).toEqual(order);
    });

    it('resumes half way instead of starting over with the 41st card', async () => {
        const first = open();
        await screen.findByText('Term c45');
        const { sessionId } = active()!;
        act(() => {
            const store = useStudySessionStore.getState();
            store.recordAnswer({
                cardUUID: 'c45',
                correct: true,
                timeSpent: 1,
                hintsUsed: 0,
            });
            store.updateCurrentCard(1);
        });
        first.unmount();

        dueByStudyset = { [SET_C]: [...ids].reverse().slice(1) };
        open();

        expect(await screen.findByText('Term c44')).toBeTruthy();
        expect(active()?.sessionId).toBe(sessionId);
        expect(active()?.currentCardIndex).toBe(1);
    });
});

describe('review results and the next session (#526)', () => {
    const open = (studysetId = SET_B) => {
        routeParams = { studysetId, mode: 'review' };
        return render(ui());
    };
    const active = () => useStudySessionStore.getState().activeSession;
    const sessionIds = () => active()?.cards.map((c) => c.cardUUID);
    const limit = (newCardsPerSession: number) =>
        useStudySettingsStore.setState({
            byMode: { review: { newCardsPerSession } },
        });
    const finishCard = async (
        term: string,
        button: 'actions.nextCard' | 'actions.finish'
    ) => {
        fireEvent.click(await screen.findByText(term));
        fireEvent.click(screen.getByRole('button', { name: /ratings.good/ }));
        fireEvent.click(screen.getByRole('button', { name: button }));
    };
    // Writing a grade makes the card studied, and no longer due.
    const saveGrade = (cardUUID: string, setId: string) => {
        unstudiedBySet[setId] = (unstudiedBySet[setId] ?? []).filter(
            (id) => id !== cardUUID
        );
        dueByStudyset[setId] = (dueByStudyset[setId] ?? []).filter(
            (id) => id !== cardUUID
        );
        return 1;
    };
    const expectUnratedStart = async () => {
        expect(
            await screen.findByRole('button', { name: 'actions.nextCard' })
        ).toHaveProperty('disabled', false);
        expect(active()?.currentCardIndex).toBe(0);
        expect(active()?.answers).toEqual([]);
    };
    // Lets a held grade write finish, even when a test fails first.
    let release: (() => void) | undefined;

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        unstudiedBySet = {};
        routeSearch = new URLSearchParams();
        navigate.mockReset();
        vi.mocked(cardProgressRepository.getReviewState).mockClear();
        vi.mocked(cardProgressRepository.addPendingGrade).mockImplementation(
            async ({ cardUUID, studysetUUID }) =>
                saveGrade(cardUUID, studysetUUID)
        );
    });

    afterEach(() => {
        release?.();
        release = undefined;
        vi.mocked(cardProgressRepository.addPendingGrade).mockImplementation(
            async () => 1
        );
    });

    it('Study more moves on to the next new cards', async () => {
        limit(2);
        unstudiedBySet = { [SET_B]: ['b1', 'b2', 'b3', 'b4'] };
        open();

        await finishCard('Bravo one', 'actions.nextCard');
        await finishCard('Bravo two', 'actions.finish');
        fireEvent.click(await screen.findByText('results.studyMore'));

        await waitFor(() => expect(sessionIds()).toEqual(['b3', 'b4']));
        expect(active()?.newCardUUIDs).toEqual(['b3', 'b4']);
    });

    it('the results say caught up, with no way on, when nothing is left', async () => {
        limit(2);
        unstudiedBySet = { [SET_B]: ['b1', 'b2'] };
        open();

        await finishCard('Bravo one', 'actions.nextCard');
        await finishCard('Bravo two', 'actions.finish');

        expect(await screen.findByText('review.caughtUp')).toBeTruthy();
        expect(screen.getByText('results.sessionDone')).toBeTruthy();
        expect(screen.queryByText('results.totalScore')).toBeNull();
        expect(screen.queryByText('results.studyMore')).toBeNull();
        expect(screen.queryByText('results.studyAgain')).toBeNull();
        expect(active()).toBeNull();
    });

    it('a finished review leaves no session behind its results; Back to Set opens the set', async () => {
        limit(2);
        unstudiedBySet = { [SET_B]: ['b1', 'b2', 'b3', 'b4'] };
        open();

        await finishCard('Bravo one', 'actions.nextCard');
        await finishCard('Bravo two', 'actions.finish');

        expect(await screen.findByText('results.studyMore')).toBeTruthy();
        expect(active()).toBeNull();

        fireEvent.click(screen.getByText('results.backToSet'));

        expect(navigate).toHaveBeenCalledWith(`/view/${SET_B}`);
        expect(active()).toBeNull();
    });

    it('a session of due cards does not offer them again', async () => {
        dueByStudyset = { [SET_A]: ['a1'] };
        open(SET_A);

        await finishCard('Alpha one', 'actions.finish');

        expect(await screen.findByText('review.caughtUp')).toBeTruthy();
        expect(screen.queryByText('results.studyMore')).toBeNull();
    });

    it('a queue that fails to reload offers Study again, which says so', async () => {
        dueByStudyset = { [SET_A]: ['a1'] };
        open(SET_A);
        await screen.findByText('Alpha one');
        vi.mocked(cardProgressRepository).getReviewState.mockRejectedValueOnce(
            new Error('blocked')
        );
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            await finishCard('Alpha one', 'actions.finish');
            fireEvent.click(await screen.findByText('results.studyAgain'));
            expect(
                await screen.findByText('unavailable.failed.title')
            ).toBeTruthy();
        } finally {
            logged.mockRestore();
        }
    });

    it('Study more waits for the last grade to be saved', async () => {
        limit(2);
        unstudiedBySet = { [SET_B]: ['b1', 'b2', 'b3', 'b4'] };
        const held = new Promise<void>((resolve) => (release = resolve));
        vi.mocked(cardProgressRepository.addPendingGrade).mockImplementation(
            async ({ cardUUID, studysetUUID }) => {
                if (cardUUID === 'b2') await held;
                return saveGrade(cardUUID, studysetUUID);
            }
        );
        open();

        await finishCard('Bravo one', 'actions.nextCard');
        await finishCard('Bravo two', 'actions.finish');

        expect((await screen.findByRole('status')).textContent).toBe('loading');
        expect(screen.queryByText('results.studyMore')).toBeNull();
        expect(screen.getByText('results.backToSet')).toBeTruthy();

        await act(async () => release!());
        fireEvent.click(await screen.findByText('results.studyMore'));

        await waitFor(() => expect(sessionIds()).toEqual(['b3', 'b4']));
        await expectUnratedStart();
    });

    it('skips an unrated flashcard without recording an answer or a grade', async () => {
        routeParams = { studysetId: SET_A, mode: 'flashcards' };
        render(ui());
        await screen.findByText('Alpha one');
        const grades = vi.mocked(cardProgressRepository).addPendingGrade.mock
            .calls;
        const before = grades.length;

        fireEvent.click(
            screen.getByRole('button', { name: 'actions.nextCard' })
        );

        expect(await screen.findByText('Alpha two')).toBeTruthy();
        expect(active()?.currentCardIndex).toBe(1);
        expect(active()?.answers).toEqual([]);
        expect(grades).toHaveLength(before);
    });

    it('flashcards outside Review restarts behind its results, and Study again starts over', async () => {
        routeParams = { studysetId: SET_A, mode: 'flashcards' };
        render(ui());
        await screen.findByText('Alpha one');
        const first = active()!.sessionId;

        await finishCard('Alpha one', 'actions.nextCard');
        await finishCard('Alpha two', 'actions.nextCard');
        await finishCard('Alpha three', 'actions.finish');

        expect(await screen.findByText('results.studyAgain')).toBeTruthy();
        expect(active()?.sessionId).not.toBe(first);
        expect(active()?.answers).toEqual([]);
        expect(sessionIds()).toEqual(['a1', 'a2', 'a3']);
        const behind = active()!.sessionId;

        fireEvent.click(screen.getByText('results.studyAgain'));

        expect(active()?.sessionId).not.toBe(behind);
        expect(sessionIds()).toEqual(['a1', 'a2', 'a3']);
        await expectUnratedStart();
        expect(cardProgressRepository.getReviewState).not.toHaveBeenCalled();
    });

    it('a review ended by auto-advance leaves no session behind its results', async () => {
        limit(2);
        unstudiedBySet = { [SET_B]: ['b1', 'b2', 'b3', 'b4'] };
        open();

        await finishCard('Bravo one', 'actions.nextCard');
        fireEvent.click(await screen.findByText('Bravo two'));
        fireEvent.click(screen.getByRole('button', { name: /ratings.good/ }));

        // The advance timer fires inside waitFor, outside act, so the store
        // update and the view's state updates render separately, as in the app.
        expect(await screen.findByText('results.studyMore')).toBeTruthy();
        await waitFor(() =>
            expect(cardProgressRepository.getReviewState).toHaveBeenCalledTimes(
                2
            )
        );
        await act(async () => {});
        expect(active()).toBeNull();

        fireEvent.click(screen.getByText('results.studyMore'));

        await waitFor(() => expect(sessionIds()).toEqual(['b3', 'b4']));
    });

    it('a limit changed during the session applies to the reloaded queue', async () => {
        limit(2);
        unstudiedBySet = { [SET_B]: ['b1', 'b2', 'b3', 'b4'] };
        open();
        await screen.findByText('Bravo one');
        act(() => {
            const session = active()!;
            useStudySessionStore
                .getState()
                .updateSettings(
                    { ...session.settings, newCardsPerSession: 1 },
                    session.cards
                );
        });

        await finishCard('Bravo one', 'actions.nextCard');
        await finishCard('Bravo two', 'actions.finish');
        fireEvent.click(await screen.findByText('results.studyMore'));

        await waitFor(() => expect(sessionIds()).toEqual(['b3']));
    });
});
