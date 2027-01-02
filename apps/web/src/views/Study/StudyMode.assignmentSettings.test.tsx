// @vitest-environment jsdom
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
    within,
} from '@testing-library/react';
import {
    type AssignmentStudySettings,
    DEFAULT_ASSIGNMENT_SETTINGS,
} from '@quizaroni/shared-types';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import { ShortcutProvider } from 'shared/keyboard/ShortcutRegistry';
import type { Card, StudySessionResult, StudySessionState } from 'shared/types';
import { useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';
import StudyMode from './StudyMode';
import { AssignmentSessionContext } from './shared/AssignmentSessionContext';
import StudyResults from './shared/StudyResults';

// jsdom has no scrollIntoView.
Element.prototype.scrollIntoView = vi.fn();

const SET_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ASSIGNMENT = '33333333-3333-4333-8333-333333333333';

const card = (id: string, term: string): Card => ({
    cardUUID: id,
    term,
    definition: `${term} def`,
    files: [],
    categories: [],
    important: false,
    notes: [],
});

const SET = {
    studysetUUID: SET_A,
    title: 'Set A',
    cards: [
        card('a1', 'Alpha one'),
        card('a2', 'Alpha two'),
        card('a3', 'Alpha three'),
    ],
};

type StudyQuery = {
    data:
        | {
              settings: AssignmentStudySettings;
              attemptsByViewer: number;
              attemptSessionIds: string[];
          }
        | null
        | undefined;
    isFetchedAfterMount: boolean;
    isError: boolean;
};

const gate = vi.hoisted(() => ({
    study: undefined as unknown as StudyQuery,
    pending: { data: [] as string[], isFetchedAfterMount: true },
    navigate: vi.fn(),
    route: { studysetId: '', mode: 'flashcards' },
}));

vi.mock('views/Textbooks/useSetChapter', () => ({
    useNextChapter: () => undefined,
}));
vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => gate.navigate,
    useParams: () => gate.route,
    useSearchParams: () => [
        new URLSearchParams('assignment=33333333-3333-4333-8333-333333333333'),
        vi.fn(),
    ],
    Navigate: ({ to }: { to: string }) => <p data-testid="navigate">{to}</p>,
    Link: ({ children }: { children: React.ReactNode }) => (
        <a href="/">{children}</a>
    ),
    NavLink: ({ children }: { children: React.ReactNode }) => (
        <a href="/">{children}</a>
    ),
}));
vi.mock('state/local/hooks/useClassStudyset', () => ({
    useStudyableSet: () => ({
        data: {
            studyset: {
                studysetUUID: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                title: 'Set A',
                cards: ['one', 'two', 'three'].map((n, i) => ({
                    cardUUID: `a${i + 1}`,
                    term: `Alpha ${n}`,
                    definition: `Alpha ${n} def`,
                    files: [],
                })),
            },
        },
        isLoading: false,
        source: 'class',
    }),
}));
vi.mock('state/api/classesAPI', async (importOriginal) => ({
    ...(await importOriginal<typeof import('state/api/classesAPI')>()),
    useStudyAssignment: () => gate.study,
}));
vi.mock('state/local/hooks/usePendingAnswerSessionIds', () => ({
    usePendingAnswerSessionIds: () => gate.pending,
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: undefined }),
}));
vi.mock('state/local/repositories', () => ({
    cardProgressRepository: {
        getByCard: vi.fn(async () => undefined),
        getReviewState: vi.fn(async () => ({
            due: new Set(),
            studied: new Set(),
        })),
        addPendingGrade: vi.fn(async () => 1),
        applyPendingGrades: vi.fn(async () => undefined),
    },
}));
vi.mock('components/ImageGallery/ImageGallery', () => ({
    default: () => null,
}));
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
vi.mock('state/local/answerQueue', () => ({
    enqueueAnswer: vi.fn(() => Promise.resolve()),
    completeAnswerSession: vi.fn(() => Promise.resolve()),
    pendingAnswerSessionIds: vi.fn(() => Promise.resolve([])),
}));
vi.mock('state/local/sync/answerSync', () => ({
    flushPendingAnswers: vi.fn(() => Promise.resolve()),
    syncPendingAnswers: vi.fn(() => Promise.resolve()),
}));
vi.mock('shared/utilities/confetti', () => ({ fireConfetti: vi.fn() }));

const ui = () => (
    <ShortcutProvider>
        <StudyMode />
    </ShortcutProvider>
);

const withSettings = (
    over: Partial<AssignmentStudySettings> = {},
    attemptSessionIds: string[] = []
) => {
    gate.study = {
        data: {
            settings: { ...DEFAULT_ASSIGNMENT_SETTINGS, ...over },
            attemptsByViewer: attemptSessionIds.length,
            attemptSessionIds,
        },
        isFetchedAfterMount: true,
        isError: false,
    };
};

const open = (mode: string) => {
    gate.route = { studysetId: SET_A, mode };
    return render(ui());
};

const active = () => useStudySessionStore.getState().activeSession;

const storeSession = (over: Partial<StudySessionState> = {}) =>
    useStudySessionStore.setState({
        activeSession: {
            studysetUUID: SET_A,
            mode: 'multiple-choice',
            cards: SET.cards,
            currentCardIndex: 1,
            answers: [
                { cardUUID: 'a1', correct: true, timeSpent: 1, hintsUsed: 0 },
            ],
            score: 10,
            streak: 1,
            maxStreak: 1,
            startTime: new Date().toISOString(),
            sessionId: 's1',
            assignmentId: ASSIGNMENT,
            settings: DEFAULT_STUDY_SETTINGS,
            ...over,
        } as StudySessionState,
    });

const advance = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms);
    });

const answerMultipleChoice = (id: string, wrong = false) => {
    const pick = wrong
        ? id === 'a1'
            ? 'Alpha two def'
            : 'Alpha one def'
        : SET.cards.find((c) => c.cardUUID === id)!.definition;
    fireEvent.click(screen.getByText(pick));
    fireEvent.click(
        screen.getByRole('button', { name: 'actions.submitAnswer' })
    );
};

// Answers every card in order, wrong for the ids in `wrong`.
const playMultipleChoice = (wrong: string[] = []) => {
    for (const id of active()!.cards.map((c) => c.cardUUID)) {
        answerMultipleChoice(id, wrong.includes(id));
        // A wrong answer waits for the student.
        if (wrong.includes(id)) {
            fireEvent.click(
                screen.getByRole('button', {
                    name: /^actions\.(nextCard|finish)$/,
                })
            );
        } else advance(2000);
    }
};

const noAttempts = () => screen.queryByText('unavailable.noAttempts.title');
const redirect = () => screen.queryByTestId('navigate')?.textContent;
const studyAgain = () => screen.queryByText('results.studyAgain');
const resultsDialog = () => screen.getByRole('dialog');

beforeEach(() => {
    cleanup();
    useStudySessionStore.setState({ activeSession: null });
    useStudySettingsStore.setState({ byMode: {} });
    gate.navigate.mockReset();
    gate.pending = { data: [], isFetchedAfterMount: true };
    withSettings();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('assignment modes', () => {
    it('a disallowed mode redirects to the first allowed one', () => {
        withSettings({ modes: ['matching', 'type-write'] });
        open('flashcards');
        expect(redirect()).toBe(
            `/study/${SET_A}/matching?assignment=${ASSIGNMENT}`
        );
    });

    it("'review' with an assignment redirects", () => {
        open('review');
        expect(redirect()).toBe(
            `/study/${SET_A}/flashcards?assignment=${ASSIGNMENT}`
        );
    });

    it('an allowed mode renders the view', async () => {
        withSettings({ modes: ['multiple-choice'] });
        open('multiple-choice');
        await act(async () => {});
        expect(redirect()).toBeUndefined();
        expect(active()?.mode).toBe('multiple-choice');
    });

    it('a failed fetch uses the cached settings; no cache uses the unrestricted defaults', async () => {
        // The queryFn falls back to the cached entry, so data is that entry.
        withSettings({ modes: ['matching'] });
        const cached = open('flashcards');
        expect(redirect()).toContain('/matching?');
        cached.unmount();

        gate.study = {
            data: undefined,
            isFetchedAfterMount: true,
            isError: true,
        };
        open('flashcards');
        await act(async () => {});
        expect(redirect()).toBeUndefined();
        expect(active()?.mode).toBe('flashcards');
    });

    it('a 404 (null) opens the view unrestricted', async () => {
        gate.study = { data: null, isFetchedAfterMount: true, isError: false };
        open('matching');
        await act(async () => {});
        expect(active()?.mode).toBe('matching');
    });
});

describe('assignment attempts', () => {
    it('out of attempts with no session to resume shows noAttempts', () => {
        withSettings({ maxAttempts: 1 }, ['x1']);
        open('multiple-choice');
        expect(noAttempts()).toBeTruthy();
        expect(active()).toBeNull();
    });

    it('a resumable session with answers still opens when out of attempts', async () => {
        withSettings({ maxAttempts: 1 }, ['s1']);
        storeSession();
        open('multiple-choice');
        await act(async () => {});
        expect(noAttempts()).toBeNull();
        expect(active()?.sessionId).toBe('s1');
    });

    it('reloading into a session with answers that is still queued uses no attempt', async () => {
        withSettings({ maxAttempts: 1 });
        gate.pending = { data: ['s1'], isFetchedAfterMount: true };
        storeSession();
        open('multiple-choice');
        await act(async () => {});
        expect(noAttempts()).toBeNull();
        expect(active()?.sessionId).toBe('s1');
    });

    it('a resumable session whose cards no longer match the set shows noAttempts', () => {
        withSettings({ maxAttempts: 1 }, ['s1']);
        storeSession({ cards: [...SET.cards, card('gone', 'Gone')] });
        open('multiple-choice');
        expect(noAttempts()).toBeTruthy();
    });

    it('out of attempts with only a zero-answer resumable session shows noAttempts', () => {
        withSettings({ maxAttempts: 1 }, ['x1']);
        storeSession({ answers: [], sessionId: 's0' });
        open('multiple-choice');
        expect(noAttempts()).toBeTruthy();
    });

    it("a zero-answer session doesn't use an attempt", async () => {
        withSettings({ maxAttempts: 1 });
        const first = open('multiple-choice');
        await act(async () => {});
        expect(active()?.answers).toHaveLength(0);
        first.unmount();
        open('multiple-choice');
        await act(async () => {});
        expect(noAttempts()).toBeNull();
    });

    it('a session both on the server and queued counts once', async () => {
        withSettings({ maxAttempts: 2 }, ['s1']);
        gate.pending = { data: ['s1'], isFetchedAfterMount: true };
        open('multiple-choice');
        await act(async () => {});
        expect(noAttempts()).toBeNull();
        playMultipleChoice();
        // s1 and this one: the last attempt.
        expect(studyAgain()).toBeNull();
    });

    it('Study again after one answered session leaves one fewer attempt', async () => {
        withSettings({ maxAttempts: 2 });
        open('multiple-choice');
        await act(async () => {});
        playMultipleChoice();
        fireEvent.click(studyAgain()!);
        await act(async () => {});
        playMultipleChoice();
        expect(studyAgain()).toBeNull();
    });

    it('a session started here that later shows up in the server ids counts once', async () => {
        withSettings({ maxAttempts: 2 });
        const { rerender } = open('multiple-choice');
        await act(async () => {});
        answerMultipleChoice('a1');
        const id = active()!.sessionId!;
        advance(2000);
        answerMultipleChoice('a2');
        advance(2000);
        answerMultipleChoice('a3');
        advance(2000);
        expect(studyAgain()).toBeTruthy();
        withSettings({ maxAttempts: 2 }, [id]);
        rerender(ui());
        expect(studyAgain()).toBeTruthy();
    });

    it('with attempts left, Back to Set opens the set', async () => {
        withSettings({ maxAttempts: 2 });
        open('multiple-choice');
        await act(async () => {});
        playMultipleChoice();
        fireEvent.click(
            within(resultsDialog()).getByRole('button', {
                name: 'results.backToSet',
            })
        );
        expect(gate.navigate).toHaveBeenLastCalledWith(`/view/${SET_A}`);
    });

    it('the last attempt has no Study again; Close, Escape and a backdrop click go home', async () => {
        withSettings({ maxAttempts: 1 });
        open('multiple-choice');
        await act(async () => {});
        playMultipleChoice();
        expect(studyAgain()).toBeNull();

        fireEvent.click(
            within(resultsDialog()).getByRole('button', {
                name: 'unavailable.home',
            })
        );
        expect(gate.navigate).toHaveBeenLastCalledWith('/');

        gate.navigate.mockReset();
        fireEvent.keyDown(resultsDialog(), { key: 'Escape' });
        expect(gate.navigate).toHaveBeenLastCalledWith('/');

        gate.navigate.mockReset();
        const backdrop = document.querySelector('.MuiBackdrop-root')!;
        fireEvent.mouseDown(backdrop);
        fireEvent.click(backdrop);
        expect(gate.navigate).toHaveBeenLastCalledWith('/');
    });

    it("the gate waits for this mount's fetch", async () => {
        // Cached from an earlier visit: no attempts used.
        gate.study = {
            data: {
                settings: { ...DEFAULT_ASSIGNMENT_SETTINGS, maxAttempts: 1 },
                attemptsByViewer: 0,
                attemptSessionIds: [],
            },
            isFetchedAfterMount: false,
            isError: false,
        };
        const { rerender } = open('multiple-choice');
        expect(screen.getByLabelText('loading')).toBeTruthy();
        expect(active()).toBeNull();

        withSettings({ maxAttempts: 1 }, ['x1']);
        rerender(ui());
        expect(noAttempts()).toBeTruthy();
    });

    it('the gate waits for the queued sessions before deciding', () => {
        withSettings({ maxAttempts: 1 });
        gate.pending = { data: [], isFetchedAfterMount: false };
        const { rerender } = open('multiple-choice');
        expect(screen.getByLabelText('loading')).toBeTruthy();

        gate.pending = { data: ['x1'], isFetchedAfterMount: true };
        rerender(ui());
        expect(noAttempts()).toBeTruthy();
    });

    it('another allowed mode checks the attempts again', async () => {
        withSettings({ maxAttempts: 1 });
        gate.pending = { data: ['s1'], isFetchedAfterMount: true };
        storeSession();
        const { rerender } = open('multiple-choice');
        await act(async () => {});
        expect(noAttempts()).toBeNull();

        gate.route = { studysetId: SET_A, mode: 'matching' };
        rerender(ui());
        expect(noAttempts()).toBeTruthy();
    });
});

describe('assignment session settings', () => {
    const openSettings = () =>
        fireEvent.click(
            screen.getAllByRole('button', { name: 'header.settings' })[0]!
        );

    it('forced shuffle starts a shuffled session and the switch is locked', async () => {
        withSettings({ shuffle: true });
        open('multiple-choice');
        await act(async () => {});
        expect(active()?.settings.shuffleCards).toBe(true);
        openSettings();
        const shuffle = screen.getByLabelText(
            'settings.shuffleCards'
        ) as HTMLInputElement;
        expect(shuffle.disabled).toBe(true);
        expect(screen.getByText('settings.setByTeacher')).toBeTruthy();
    });

    it("a forced timer runs multiple choice timed at the teacher's pace", async () => {
        withSettings({ timePerCard: 20 });
        open('multiple-choice');
        await act(async () => {});
        expect(active()?.settings).toMatchObject({
            timedMode: true,
            timePerCard: 20,
        });
        openSettings();
        expect(
            (screen.getByLabelText('settings.timedMode') as HTMLInputElement)
                .disabled
        ).toBe(true);
    });

    it("the teacher's forced values aren't remembered for personal study", async () => {
        withSettings({ shuffle: true, timePerCard: 20 });
        open('multiple-choice');
        await act(async () => {});
        openSettings();
        fireEvent.click(screen.getByLabelText('settings.hideImages'));
        fireEvent.click(
            screen.getByRole('button', { name: 'settings.saveSettings' })
        );
        expect(active()?.settings).toMatchObject({
            shuffleCards: true,
            timedMode: true,
            timePerCard: 20,
            hideImages: true,
        });
        const remembered =
            useStudySettingsStore.getState().byMode['multiple-choice'];
        expect(remembered).toMatchObject({
            shuffleCards: false,
            timedMode: false,
            hideImages: true,
        });
    });
});

describe('assignment hidden results and target', () => {
    it('hideResults hides the header score and streak', async () => {
        withSettings({ hideResults: true });
        open('multiple-choice');
        await act(async () => {});
        answerMultipleChoice('a1');
        expect(active()?.streak).toBe(1);
        expect(screen.queryByText('header.score')).toBeNull();
        expect(screen.queryByText('header.streak')).toBeNull();
    });

    it('without hideResults the header shows them', async () => {
        open('multiple-choice');
        await act(async () => {});
        answerMultipleChoice('a1');
        expect(screen.getByText('header.score')).toBeTruthy();
        expect(screen.getByText('header.streak')).toBeTruthy();
    });

    it('hideResults still shows right/wrong feedback on each card', async () => {
        withSettings({ hideResults: true });
        open('multiple-choice');
        await act(async () => {});
        answerMultipleChoice('a1');
        expect(screen.getByText('multipleChoice.correctFeedback')).toBeTruthy();
    });

    it('hideResults leaves every score off the results but keeps the time and buttons', async () => {
        withSettings({ hideResults: true, targetAccuracy: 50 });
        open('multiple-choice');
        await act(async () => {});
        playMultipleChoice();
        const dialog = within(resultsDialog());
        expect(dialog.getByText('results.hiddenTitle')).toBeTruthy();
        expect(dialog.getByText('results.hiddenBody')).toBeTruthy();
        expect(dialog.getByText('results.time')).toBeTruthy();
        expect(dialog.getByText('results.studyAgain')).toBeTruthy();
        for (const key of [
            'results.totalScore',
            'results.correct',
            'results.accuracy',
            'results.bestStreak',
            'results.newAchievements',
            'results.targetReached',
            'results.targetNotYet',
        ]) {
            expect(dialog.queryByText(key)).toBeNull();
        }
    });

    it('the target line reads reached at or above the target, by first-try accuracy', async () => {
        withSettings({ targetAccuracy: 67 });
        open('multiple-choice');
        await act(async () => {});
        // 2 of 3 right on the first try: 66.7%, shown as 67%.
        playMultipleChoice(['a1']);
        expect(screen.getByText('results.targetReached')).toBeTruthy();
    });

    it('the target line reads not yet below the target', async () => {
        withSettings({ targetAccuracy: 67 });
        open('multiple-choice');
        await act(async () => {});
        playMultipleChoice(['a1', 'a2']);
        expect(screen.getByText('results.targetNotYet')).toBeTruthy();
    });

    it('no target line without a target', async () => {
        open('multiple-choice');
        await act(async () => {});
        playMultipleChoice();
        expect(screen.queryByText('results.targetReached')).toBeNull();
        expect(screen.queryByText('results.targetNotYet')).toBeNull();
    });

    it('no target line when the result has no first-try accuracy', () => {
        const result: StudySessionResult = {
            sessionUUID: 's1',
            studysetUUID: SET_A,
            mode: 'multiple-choice',
            totalCards: 3,
            correctAnswers: 3,
            score: 30,
            timeSpent: 10,
            accuracy: 100,
            streak: 3,
            completedAt: new Date().toISOString(),
            achievements: [],
            assignmentId: ASSIGNMENT,
        };
        render(
            <AssignmentSessionContext.Provider
                value={{
                    assignmentId: ASSIGNMENT,
                    settings: {
                        ...DEFAULT_ASSIGNMENT_SETTINGS,
                        targetAccuracy: 80,
                    },
                    overrides: {},
                    attemptsLeft: null,
                }}
            >
                <StudyResults
                    open
                    result={result}
                    onStudyAgain={vi.fn()}
                    credits={undefined}
                />
            </AssignmentSessionContext.Provider>
        );
        expect(screen.getByText('results.totalScore')).toBeTruthy();
        expect(screen.queryByText('results.targetReached')).toBeNull();
        expect(screen.queryByText('results.targetNotYet')).toBeNull();
    });
});
