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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import { getSides } from 'shared/utilities/studySettings';
import type { AnswerWith, StudyMode as StudyModeId } from 'shared/types';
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

vi.mock('views/Textbooks/useSetChapter', () => ({
    useNextChapter: () => undefined,
}));
vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string) => k,
        i18n: { language: 'en' },
    }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => vi.fn(),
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
let loadingSet = false;
vi.mock('state/local/hooks/useClassStudyset', () => ({
    useStudyableSet: (studysetUUID: string) =>
        loadingSet
            ? { data: undefined, isLoading: true, source: null }
            : {
                  data: { studyset: sets[studysetUUID] },
                  isLoading: false,
                  source: 'owned',
              },
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: undefined }),
}));
vi.mock('state/local/repositories', () => ({
    cardProgressRepository: {
        getByCard: vi.fn(async () => undefined),
        // Every card of the set has been studied, so Review has no new
        // cards (#428).
        getReviewState: vi.fn(async (id: string) => ({
            due: new Set(dueByStudyset[id] ?? []),
            studied: new Set(
                (sets[id]?.cards ?? []).map(
                    (c: { cardUUID: string }) => c.cardUUID
                )
            ),
        })),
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

const active = () => useStudySessionStore.getState().activeSession;
const totalSessions = () =>
    useStudySessionStore.getState().statistics.totalSessions;

const advance = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms);
    });

const gradeFlashcard = async (term: string, grade: string) => {
    fireEvent.click(screen.getByText(term));
    await act(async () => {});
    fireEvent.click(
        screen.getByRole('button', { name: new RegExp(`ratings.${grade}`) })
    );
    advance(500);
    await act(async () => {});
};

const open = (mode: string) => {
    routeParams = { studysetId: SET_A, mode };
    return render(ui());
};

const openSettingsAndSave = (toggle?: string) => {
    fireEvent.click(
        screen.getAllByRole('button', { name: 'header.settings' })[0]!
    );
    if (toggle) fireEvent.click(screen.getByLabelText(toggle));
    fireEvent.click(
        screen.getByRole('button', { name: 'settings.saveSettings' })
    );
};

const matchPair = (term: string) => {
    fireEvent.click(screen.getByText(term));
    fireEvent.click(screen.getByText(`${term} def`));
};

const answerFirstCard: Record<string, () => Promise<void> | void> = {
    flashcards: async () => {
        fireEvent.click(screen.getByText('Alpha one'));
        await act(async () => {});
        fireEvent.click(screen.getByRole('button', { name: /ratings.good/ }));
    },
    'multiple-choice': () => {
        fireEvent.click(screen.getByText('Alpha one def'));
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );
    },
    'type-write': () => {
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'Alpha one def' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );
    },
    matching: () => matchPair('Alpha one'),
};

describe('StudyMode remembered settings (#425)', () => {
    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        routeSearch = new URLSearchParams();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('settings saved in a mode are used the next time it opens', async () => {
        const first = open('flashcards');
        await act(async () => {});
        openSettingsAndSave('settings.autoAdvance');
        expect(active()?.settings.autoAdvance).toBe(false);
        first.unmount();

        useStudySessionStore.setState({ activeSession: null });
        const second = open('flashcards');
        await act(async () => {});
        expect(active()?.settings.autoAdvance).toBe(false);
        second.unmount();

        useStudySessionStore.setState({ activeSession: null });
        open('multiple-choice');
        await act(async () => {});
        expect(active()?.settings.autoAdvance).toBe(true);
    });

    it.each(['flashcards', 'multiple-choice', 'type-write', 'matching'])(
        '%s: saving settings mid-session keeps the place and score',
        async (mode) => {
            open(mode);
            await act(async () => {});
            await answerFirstCard[mode]!();
            const before = active()!;
            expect(before.answers).toHaveLength(1);

            openSettingsAndSave('settings.hideImages');

            const after = active()!;
            expect(after.settings.hideImages).toBe(true);
            expect(after.sessionId).toBe(before.sessionId);
            expect(after.currentCardIndex).toBe(before.currentCardIndex);
            expect(after.score).toBe(before.score);
            expect(after.answers).toEqual(before.answers);
        }
    );

    it('multiple-choice: saving while the feedback shows keeps it, then advances', async () => {
        open('multiple-choice');
        await act(async () => {});
        answerFirstCard['multiple-choice']!();
        openSettingsAndSave('settings.hideImages');

        expect(
            screen.queryByRole('button', { name: 'actions.submitAnswer' })
        ).toBeNull();
        expect(screen.getByText('multipleChoice.correctFeedback')).toBeTruthy();
        expect(active()?.answers).toHaveLength(1);

        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(active()?.currentCardIndex).toBe(1);
        expect(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        ).toBeTruthy();
    });

    it('type-write: saving after a wrong answer keeps the feedback', async () => {
        open('type-write');
        await act(async () => {});
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'nothing like it' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );
        openSettingsAndSave('settings.hideImages');

        expect(
            screen.getByText('typeWriteStudy.feedbackIncorrect')
        ).toBeTruthy();
        // Still open: the student can say they were right.
        expect(active()?.answers).toHaveLength(0);
        // The closing dialog still hides the page from role queries.
        expect(screen.getByDisplayValue('nothing like it')).toBeTruthy();
    });

    it('matching: saving mid-game keeps the matched tiles', async () => {
        open('matching');
        await act(async () => {});
        matchPair('Alpha one');
        openSettingsAndSave('settings.hideImages');

        // The matched pair can't be matched twice; the rest finish the game.
        matchPair('Alpha one');
        expect(active()?.answers).toHaveLength(1);
        const sessionsBefore = totalSessions();
        matchPair('Alpha two');
        matchPair('Alpha three');
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(totalSessions()).toBe(sessionsBefore + 1);
    });

    it('matching with Shuffle off: Study again starts an unmatched board', async () => {
        open('matching');
        await act(async () => {});
        for (const term of ['Alpha one', 'Alpha two', 'Alpha three']) {
            matchPair(term);
        }
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'results.studyAgain' })
        );
        const { sessionId } = active()!;
        expect(active()?.answers).toHaveLength(0);

        matchPair('Alpha two');
        expect(active()?.sessionId).toBe(sessionId);
        expect(active()?.answers.map((a) => a.cardUUID)).toEqual(['a2']);
    });
});

const rememberAnswerWith = (
    mode: StudyModeId,
    answerWith: AnswerWith,
    extra: Record<string, unknown> = {}
) =>
    useStudySettingsStore.setState({
        byMode: { [mode]: { ...DEFAULT_STUDY_SETTINGS, answerWith, ...extra } },
    });

const chooseAnswerWith = (label: string) => {
    fireEvent.click(
        screen.getAllByRole('button', { name: 'header.settings' })[0]!
    );
    fireEvent.click(screen.getByRole('button', { name: label }));
    fireEvent.click(
        screen.getByRole('button', { name: 'settings.saveSettings' })
    );
};

describe('StudyMode Answer with (#426)', () => {
    const original = sets[SET_A];
    const before = JSON.stringify(original.cards);
    const spoken: string[] = [];

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        routeSearch = new URLSearchParams();
        spoken.length = 0;
        vi.stubGlobal(
            'SpeechSynthesisUtterance',
            class {
                voice: unknown = null;
                constructor(public text: string) {}
            }
        );
        Object.defineProperty(window, 'speechSynthesis', {
            configurable: true,
            value: {
                cancel: vi.fn(),
                getVoices: () => [],
                speak: (u: { text: string }) => spoken.push(u.text),
            },
        });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        sets[SET_A] = original;
        // The set's cards are never changed by studying them.
        expect(JSON.stringify(original.cards)).toBe(before);
    });

    it('flashcards: Term shows the definition first and speaks the term', async () => {
        rememberAnswerWith('flashcards', 'term', { audioEnabled: true });
        open('flashcards');
        await act(async () => {});
        fireEvent.click(screen.getByText('Alpha one def'));
        await act(async () => {});
        expect(spoken).toEqual(['Alpha one']);
    });

    describe('with a clip on both sides of the first card', () => {
        const clip = (association: string, key = association) => ({
            association,
            contentType: 'audio/wav',
            key,
            name: 'clip.wav',
            signedURL: `/api/files/${key}`,
            // Unknown, so it streams.
            size: 0,
        });
        const played: string[] = [];

        beforeEach(() => {
            played.length = 0;
            vi.stubGlobal(
                'Audio',
                class {
                    src = '';
                    pause() {}
                    play() {
                        played.push(this.src);
                        return Promise.resolve();
                    }
                }
            );
            const [first, second, ...rest] = original.cards;
            sets[SET_A] = {
                ...original,
                cards: [
                    { ...first, files: [clip('term'), clip('definition')] },
                    { ...second, files: [clip('term', 'second-term')] },
                    ...rest,
                ],
            };
        });

        it('flashcards: plays the front on arrival and the answer on flip', async () => {
            rememberAnswerWith('flashcards', 'definition', {
                audioEnabled: true,
            });
            open('flashcards');
            await act(async () => {});
            expect(played).toEqual(['/api/files/term']);
            fireEvent.click(screen.getByText('Alpha one'));
            await act(async () => {});
            expect(played).toEqual([
                '/api/files/term',
                '/api/files/definition',
            ]);
            expect(spoken).toEqual([]);

            // Auto-advance moves on from a timer; the next card's front
            // plays, and its answer must not be read before it is flipped.
            fireEvent.click(
                screen.getByRole('button', { name: /ratings.good/ })
            );
            await act(async () => vi.advanceTimersByTime(1000));
            screen.getByText('Alpha two');
            expect(spoken).toEqual([]);
            expect(played.slice(2)).toEqual(['/api/files/second-term']);
        });

        it('flashcards: plays nothing by itself while Audio is off', async () => {
            rememberAnswerWith('flashcards', 'definition', {
                audioEnabled: false,
            });
            open('flashcards');
            await act(async () => {});
            fireEvent.click(screen.getByText('Alpha one'));
            await act(async () => {});
            expect(played).toEqual([]);
        });

        it.each(['multiple-choice', 'type-write'])(
            '%s: offers only the clip of what is asked',
            async (mode) => {
                rememberAnswerWith(mode as never, 'definition');
                open(mode);
                await act(async () => {});
                screen.getByRole('button', { name: 'cardAudio.playTerm' });
                expect(
                    screen.queryByRole('button', {
                        name: 'cardAudio.playDefinition',
                    })
                ).toBeNull();
            }
        );
    });

    it('multiple-choice: Term asks the definition and offers terms', async () => {
        rememberAnswerWith('multiple-choice', 'term');
        open('multiple-choice');
        await act(async () => {});
        expect(screen.getByText('Alpha one def')).toBeTruthy();
        expect(screen.getByText('Alpha two')).toBeTruthy();
        fireEvent.click(screen.getByText('Alpha one'));
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );
        expect(active()?.answers[0]?.correct).toBe(true);
    });

    it('type-write: Term grades the typed term', async () => {
        rememberAnswerWith('type-write', 'term');
        open('type-write');
        await act(async () => {});
        expect(screen.getByText('typeWriteStudy.typeTermBelow')).toBeTruthy();
        expect(screen.getByText('Alpha one def')).toBeTruthy();
        fireEvent.change(screen.getByRole('textbox'), {
            target: { value: 'Alpha one' },
        });
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );
        expect(active()?.answers[0]?.correct).toBe(true);
    });

    it('matching: Term puts the definitions in the left column', async () => {
        rememberAnswerWith('matching', 'term');
        open('matching');
        await act(async () => {});
        const headers = screen
            .getAllByRole('heading')
            .map((h) => h.textContent)
            .filter((text) => text?.startsWith('matching.'));
        expect(headers).toEqual(['matching.definitions', 'matching.terms']);
        fireEvent.click(screen.getByText('Alpha one def'));
        fireEvent.click(screen.getByText('Alpha one'));
        expect(active()?.answers.map((a) => a.cardUUID)).toEqual(['a1']);
    });

    it('type-write: Mixed asks each card from the side its seed picks', async () => {
        useStudySessionStore.getState().startSession({
            studysetUUID: SET_A,
            mode: 'type-write',
            cards: original.cards,
            sessionId: 'seed-1',
            settings: { ...DEFAULT_STUDY_SETTINGS, answerWith: 'mixed' },
        });
        open('type-write');
        await act(async () => {});
        const sides = getSides(original.cards[0], 'mixed', 'seed-1');
        expect(screen.getByText(sides.prompt)).toBeTruthy();
    });

    it('multiple-choice: Mixed shows an edited card on resume, on the same side', async () => {
        useStudySessionStore.getState().startSession({
            studysetUUID: SET_A,
            mode: 'multiple-choice',
            cards: original.cards,
            sessionId: 'seed-2',
            settings: { ...DEFAULT_STUDY_SETTINGS, answerWith: 'mixed' },
        });
        const first = open('multiple-choice');
        await act(async () => {});
        first.unmount();

        const edited = {
            ...card('a1', 'Alpha one edited'),
            definition: 'Alpha one edited def',
        };
        sets[SET_A] = {
            ...original,
            cards: [edited, ...original.cards.slice(1)],
        };
        open('multiple-choice');
        await act(async () => {});

        expect(active()?.sessionId).toBe('seed-2');
        const sides = getSides(edited as never, 'mixed', 'seed-2');
        expect(screen.getByText(sides.prompt)).toBeTruthy();
        expect(screen.getByText(sides.answer)).toBeTruthy();
    });

    it('multiple-choice: switching to Term keeps the answered card and applies from the next', async () => {
        open('multiple-choice');
        await act(async () => {});
        fireEvent.click(screen.getByText('Alpha one def'));
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );
        chooseAnswerWith('settings.answerWithTerm');

        expect(active()?.settings.answerWith).toBe('term');
        expect(screen.getByText('Alpha one')).toBeTruthy();
        expect(screen.getByText('Alpha one def')).toBeTruthy();
        expect(screen.getByText('Alpha two def')).toBeTruthy();

        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(active()?.currentCardIndex).toBe(1);
        // Card 2 now asks its definition and offers terms.
        expect(screen.getByText('Alpha two def')).toBeTruthy();
        expect(screen.getByText('Alpha two')).toBeTruthy();
        expect(screen.queryByText('Alpha one def')).toBeNull();
    });

    it('flashcards: switching the side turns a flipped card back over', async () => {
        routeParams = { studysetId: SET_A, mode: 'flashcards' };
        render(uiWithKeys());
        await act(async () => {});
        fireEvent.click(screen.getByText('Alpha one'));
        await act(async () => {});
        chooseAnswerWith('settings.answerWithTerm');
        await act(async () => {});

        expect(screen.getByText('Alpha one def')).toBeTruthy();
        // Grading needs the card flipped, so a grade key does nothing yet.
        fireEvent.keyDown(document.body, { key: '3' });
        expect(active()?.answers).toHaveLength(0);
    });

    it('multiple-choice: distractors never repeat a text', async () => {
        sets[SET_A] = {
            ...original,
            cards: [
                card('a1', 'Alpha one'),
                { ...card('a2', 'Alpha two'), definition: 'Same def' },
                { ...card('a3', 'Alpha three'), definition: 'Same def' },
                card('a4', 'Alpha four'),
                card('a5', 'Alpha five'),
            ],
        };
        open('multiple-choice');
        await act(async () => {});

        const options = screen
            .getAllByRole('radio')
            .map((radio) => radio.closest('label')?.textContent?.trim() ?? '');
        expect(options).toHaveLength(4);
        expect(new Set(options).size).toBe(4);
        expect(options).not.toContain('multipleChoice.optionPlaceholder');
    });

    it('multiple-choice: a language set never offers a second right answer', async () => {
        useStudySettingsStore.setState({
            byMode: { 'multiple-choice': { shuffleCards: false } },
        });
        sets[SET_A] = {
            ...original,
            metadata: { termLanguage: 'es', definitionLanguage: 'en' },
            cards: [
                { ...card('a1', 'banco'), definition: 'bank' },
                { ...card('a2', 'banco'), definition: 'bench' },
                { ...card('a3', 'agua'), definition: 'water' },
                { ...card('a4', 'mesa'), definition: 'table' },
            ],
        };
        routeParams = { studysetId: SET_A, mode: 'multiple-choice' };
        // Listen looks up the account's voice.
        render(
            <QueryClientProvider client={new QueryClient()}>
                {ui()}
            </QueryClientProvider>
        );
        await act(async () => {});
        expect(screen.getByText('bank')).toBeTruthy();
        expect(screen.getByText('water')).toBeTruthy();
        expect(screen.queryByText('bench')).toBeNull();
    });
});

describe('StudyMode card subsets (#424)', () => {
    const SET_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const ASSIGNMENT = '33333333-3333-4333-8333-333333333333';
    const flagged = (
        id: string,
        term: string,
        important: boolean,
        categories: string[]
    ) => ({ ...card(id, term), important, categories });

    const openC = (mode: string, search = '') => {
        routeParams = { studysetId: SET_C, mode };
        routeSearch = new URLSearchParams(search);
        return render(ui());
    };
    const sessionIds = () => active()?.cards.map((c) => c.cardUUID);

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        loadingSet = false;
        sets[SET_C] = {
            studysetUUID: SET_C,
            title: 'Set C',
            cards: [
                flagged('c1', 'Charlie one', true, ['Bio']),
                flagged('c2', 'Charlie two', false, ['Chem']),
                flagged('c3', 'Charlie three', true, []),
                flagged('c4', 'Charlie four', false, ['Bio', 'Chem']),
            ],
        };
    });

    afterEach(() => {
        delete sets[SET_C];
        loadingSet = false;
    });

    it.each(['flashcards', 'multiple-choice', 'matching', 'type-write'])(
        '%s from the Important tab studies only important cards',
        async (mode) => {
            openC(mode, 'cards=starred');
            await waitFor(() => expect(active()?.mode).toBe(mode));
            expect(sessionIds()).toEqual(['c1', 'c3']);
            expect(active()?.cardFilter).toBe('starred');
        }
    );

    it('a category tab studies only that category', async () => {
        openC('flashcards', 'category=Bio');
        await waitFor(() => expect(active()).not.toBeNull());
        expect(sessionIds()).toEqual(['c1', 'c4']);
        expect(active()?.cardFilter).toBe('category:Bio');
    });

    it('an empty subset says so', async () => {
        sets[SET_C].cards = sets[SET_C].cards.map((c: object) => ({
            ...c,
            important: false,
        }));
        const view = openC('flashcards', 'cards=starred');
        expect(
            await screen.findByText('unavailable.noStarred.title')
        ).toBeTruthy();
        view.unmount();

        openC('matching', 'category=Physics');
        expect(
            await screen.findByText('unavailable.noCategory.title')
        ).toBeTruthy();
        expect(active()).toBeNull();
    });

    it('review applies the subset on top of the due cards', async () => {
        dueByStudyset = { [SET_C]: ['c1', 'c2', 'c3'] };
        openC('review', 'cards=starred');
        await waitFor(() => expect(active()?.mode).toBe('review'));
        expect(sessionIds()).toEqual(['c1', 'c3']);
    });

    it('review with no due cards in the subset is caught up', async () => {
        dueByStudyset = { [SET_C]: ['c2'] };
        openC('review', 'cards=starred');
        expect(await screen.findByText('review.caughtUp')).toBeTruthy();
    });

    it('an assignment studies the whole set even from a subset link', async () => {
        openC('flashcards', `assignment=${ASSIGNMENT}&cards=starred`);
        await waitFor(() => expect(active()?.assignmentId).toBe(ASSIGNMENT));
        expect(sessionIds()).toEqual(['c1', 'c2', 'c3', 'c4']);
    });

    it('a whole-set session is not resumed by a subset route', async () => {
        const whole = openC('flashcards');
        await waitFor(() => expect(sessionIds()).toHaveLength(4));
        const { sessionId } = active()!;
        whole.unmount();

        openC('flashcards', 'cards=starred');
        await waitFor(() => expect(sessionIds()).toEqual(['c1', 'c3']));
        expect(active()?.sessionId).not.toBe(sessionId);
    });

    it('a subset route renders once the set finishes loading', async () => {
        loadingSet = true;
        const view = openC('flashcards', 'cards=starred');
        expect(screen.getByLabelText('loading')).toBeTruthy();

        loadingSet = false;
        view.rerender(ui());
        expect(await screen.findByText('Charlie one')).toBeTruthy();
    });
});

describe('Multiple Choice feedback (#875, #779)', () => {
    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        routeSearch = new URLSearchParams();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const openQuiz = async (settings: object = {}) => {
        useStudySettingsStore.setState({
            byMode: {
                'multiple-choice': { ...DEFAULT_STUDY_SETTINGS, ...settings },
            },
        });
        routeParams = { studysetId: SET_A, mode: 'multiple-choice' };
        const view = render(uiWithKeys());
        await act(async () => {});
        return view;
    };
    const radio = (name: string) =>
        screen.getByRole<HTMLInputElement>('radio', { name });
    // As a mouse does it, which leaves focus on the radio.
    const clickAnswer = (name: string) => {
        fireEvent.pointerDown(radio(name));
        radio(name).focus();
        fireEvent.click(radio(name));
    };
    const press = (key: string, repeat = false) =>
        fireEvent.keyDown(document.activeElement!, { key, repeat });
    const nextButton = () =>
        screen.queryByRole('button', { name: 'actions.nextCard' });

    it.each([
        ['a right answer with Auto-Advance off', 'Alpha one def', false],
        ['a wrong answer with Auto-Advance on', 'Alpha two def', true],
    ])('waits after %s', async (_, answer, autoAdvance) => {
        await openQuiz({ autoAdvance });
        clickAnswer(answer);
        press('Enter');
        advance(60_000);
        expect(active()?.currentCardIndex).toBe(0);
        expect(document.activeElement).toBe(nextButton());

        fireEvent.click(nextButton()!);
        expect(active()?.currentCardIndex).toBe(1);
        expect(active()?.answers).toHaveLength(1);
        expect(nextButton()).toBeNull();
        // The button is gone, so focus goes to the new question.
        expect(document.activeElement?.textContent).toBe('Alpha two');
    });

    it('moves on once after a right answer that is skipped early', async () => {
        await openQuiz();
        clickAnswer('Alpha one def');
        press('Enter');
        fireEvent.click(nextButton()!);
        advance(2000);
        expect(active()?.currentCardIndex).toBe(1);
    });

    it('number keys still change a clicked answer', async () => {
        await openQuiz();
        const radios = screen.getAllByRole<HTMLInputElement>('radio');
        fireEvent.pointerDown(radios[0]!);
        radios[0]!.focus();
        fireEvent.click(radios[0]!);
        press('3');
        expect(radios.map((r) => r.checked)).toEqual([
            false,
            false,
            true,
            false,
        ]);
    });

    it.each(['mouse', 'keyboard'])(
        "holding Enter doesn't skip the feedback, by %s",
        async (by) => {
            await openQuiz();
            clickAnswer('Alpha two def');
            if (by === 'keyboard') press('Tab');
            press('Enter');
            expect(document.activeElement).toBe(nextButton());
            // Prevented, or the browser would press the focused button.
            expect(press('Enter', true)).toBe(false);
            expect(active()?.currentCardIndex).toBe(0);
        }
    );

    it('announces the result in a status that was already there', async () => {
        await openQuiz();
        const status = screen.getByRole('status');
        expect(status.textContent).toBe('');
        clickAnswer('Alpha two def');
        press('Enter');
        expect(status.textContent).toBe('multipleChoice.incorrectFeedback');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it("the second click of a double-click doesn't skip the feedback", async () => {
        await openQuiz();
        clickAnswer('Alpha two def');
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' }),
            { detail: 1 }
        );
        fireEvent.click(nextButton()!, { detail: 2 });
        expect(active()?.currentCardIndex).toBe(0);
        fireEvent.click(nextButton()!, { detail: 1 });
        expect(active()?.currentCardIndex).toBe(1);
    });

    const fakeCountdown = () => {
        vi.useRealTimers();
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'setInterval',
                'clearInterval',
            ],
        });
    };

    // One tick at a time, so each one renders as in a browser.
    const countDown = () => {
        for (let ms = 0; ms < 15_000; ms += 100) advance(100);
    };

    it("the timer doesn't run behind the results", async () => {
        fakeCountdown();
        await openQuiz({ timedMode: true, timePerCard: 10 });
        for (const n of ['one', 'two', 'three']) {
            clickAnswer(`Alpha ${n} def`);
            press('Enter');
            advance(2000);
        }
        expect(screen.getByText('results.studyAgain')).toBeTruthy();
        countDown();
        expect(active()?.answers).toEqual([]);
    });

    it('waits when the time runs out', async () => {
        fakeCountdown();
        await openQuiz({ timedMode: true, timePerCard: 10 });
        countDown();
        expect(active()?.currentCardIndex).toBe(0);
        expect(active()?.answers).toHaveLength(1);
        expect(document.activeElement).toBe(nextButton());
    });

    it('goes on to the next card when reopened on an answered one', async () => {
        const { unmount } = await openQuiz();
        clickAnswer('Alpha two def');
        press('Enter');
        unmount();
        await openQuiz();
        expect(active()?.currentCardIndex).toBe(1);
        expect(active()?.answers).toHaveLength(1);
    });
});

describe('StudyMode headings (#500)', () => {
    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        routeSearch = new URLSearchParams();
    });

    it.each(['flashcards', 'multiple-choice', 'matching', 'type-write'])(
        '%s: the set title is the only h1',
        async (mode) => {
            open(mode);
            await act(async () => {});
            const h1s = screen.getAllByRole('heading', { level: 1 });
            expect(h1s.map((h) => h.textContent)).toEqual(['Set A']);
        }
    );
});

describe('StudyMode page scroll (#413)', () => {
    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        routeSearch = new URLSearchParams();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each(['flashcards', 'multiple-choice', 'type-write'])(
        '%s: the next card starts at the top',
        async (mode) => {
            open(mode);
            await act(async () => {});
            const page = document.querySelector('[data-study-page]')!;
            page.scrollTop = 100;

            await answerFirstCard[mode]!();
            expect(page.scrollTop).toBe(100);

            act(() => {
                vi.advanceTimersByTime(2500);
            });
            expect(active()?.currentCardIndex).toBe(1);
            expect(page.scrollTop).toBe(0);
        }
    );
});

describe('StudyMode retry missed cards (#427)', () => {
    const ASSIGNMENT = '33333333-3333-4333-8333-333333333333';

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        dueByStudyset = {};
        routeSearch = new URLSearchParams();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const retryButton = () => screen.queryByText('results.studyMissed');
    const sessionIds = () => active()?.cards.map((c) => c.cardUUID);

    // Answers every multiple-choice card, picking the wrong option for the
    // cards in `wrong`.
    const playMultipleChoice = (wrong: string[] = []) => {
        for (const id of ['a1', 'a2', 'a3']) {
            const pick = wrong.includes(id)
                ? id === 'a2'
                    ? 'Alpha one def'
                    : 'Alpha two def'
                : sets[SET_A].cards.find(
                      (c: { cardUUID: string }) => c.cardUUID === id
                  ).definition;
            fireEvent.click(screen.getByText(pick));
            fireEvent.click(
                screen.getByRole('button', { name: 'actions.submitAnswer' })
            );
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

    it('multiple-choice: retries exactly the missed cards in the same mode', async () => {
        open('multiple-choice');
        await act(async () => {});
        playMultipleChoice(['a1']);

        fireEvent.click(retryButton()!);
        expect(active()?.mode).toBe('multiple-choice');
        expect(sessionIds()).toEqual(['a1']);
        expect(active()?.retryCardUUIDs).toEqual(['a1']);
        expect(active()?.currentCardIndex).toBe(0);
    });

    it('multiple-choice: no misses, no retry button', async () => {
        open('multiple-choice');
        await act(async () => {});
        playMultipleChoice();
        expect(screen.getByText('results.studyAgain')).toBeTruthy();
        expect(retryButton()).toBeNull();
    });

    it('flashcards: a card graded Again is missed', async () => {
        open('flashcards');
        await act(async () => {});
        await gradeFlashcard('Alpha one', 'good');
        await gradeFlashcard('Alpha two', 'again');
        await gradeFlashcard('Alpha three', 'good');

        fireEvent.click(retryButton()!);
        expect(sessionIds()).toEqual(['a2']);
    });

    it('type-write: a wrong answer is missed', async () => {
        open('type-write');
        await act(async () => {});
        for (const value of ['Alpha one def', 'wrong', 'Alpha three def']) {
            fireEvent.change(screen.getByRole('textbox'), {
                target: { value },
            });
            fireEvent.click(
                screen.getByRole('button', { name: 'actions.submitAnswer' })
            );
            // A wrong answer waits for the student.
            const next = screen.getByRole('button', {
                name: /^actions\.(nextCard|finish)$/,
            });
            if (value === 'wrong') fireEvent.click(next);
            else advance(2500);
        }

        fireEvent.click(retryButton()!);
        expect(sessionIds()).toEqual(['a2']);
    });

    it('matching: a wrong pair across the columns misses both cards', async () => {
        open('matching');
        await act(async () => {});
        fireEvent.click(screen.getByText('Alpha one'));
        fireEvent.click(screen.getByText('Alpha two def'));
        advance(800);
        for (const term of ['Alpha one', 'Alpha two', 'Alpha three']) {
            matchPair(term);
        }
        const answers = active()!.answers;
        expect(answers.map((a) => [a.cardUUID, a.correct])).toEqual([
            ['a1', false],
            ['a2', false],
            ['a3', true],
        ]);
        advance(1000);

        fireEvent.click(retryButton()!);
        expect(sessionIds()).toEqual(['a1', 'a2']);
    });

    it('an assignment session offers no retry', async () => {
        routeParams = { studysetId: SET_A, mode: 'multiple-choice' };
        routeSearch = new URLSearchParams(`assignment=${ASSIGNMENT}`);
        render(ui());
        await act(async () => {});
        playMultipleChoice(['a1']);
        expect(screen.getByText('results.studyAgain')).toBeTruthy();
        expect(retryButton()).toBeNull();
    });

    it('a retry from a subset keeps the subset and is not replaced', async () => {
        const original = sets[SET_A];
        sets[SET_A] = {
            ...sets[SET_A],
            cards: sets[SET_A].cards.map((c: object) => ({
                ...c,
                important: true,
            })),
        };
        try {
            routeParams = { studysetId: SET_A, mode: 'multiple-choice' };
            routeSearch = new URLSearchParams('cards=starred');
            render(ui());
            await act(async () => {});
            playMultipleChoice(['a3']);
            fireEvent.click(retryButton()!);
            await act(async () => {});

            expect(active()?.cardFilter).toBe('starred');
            expect(active()?.retryCardUUIDs).toEqual(['a3']);
            expect(sessionIds()).toEqual(['a3']);
        } finally {
            sets[SET_A] = original;
        }
    });

    it('multiple-choice: a retry resumes after leaving, and Study again studies everything', async () => {
        const first = open('multiple-choice');
        await act(async () => {});
        playMultipleChoice(['a2']);
        fireEvent.click(retryButton()!);
        const { sessionId } = active()!;
        first.unmount();

        open('multiple-choice');
        await act(async () => {});
        expect(active()?.sessionId).toBe(sessionId);
        expect(sessionIds()).toEqual(['a2']);

        fireEvent.click(screen.getByText('Alpha two def'));
        fireEvent.click(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        );
        advance(2000);
        fireEvent.click(screen.getByText('results.studyAgain'));
        expect(sessionIds()).toEqual(['a1', 'a2', 'a3']);
        expect(active()?.retryCardUUIDs).toBeUndefined();
    });

    it('review: a retry resumes when nothing is due, then ends on the caught-up page', async () => {
        dueByStudyset = { [SET_A]: ['a1', 'a2', 'a3'] };
        const first = open('review');
        await act(async () => {});
        await gradeFlashcard('Alpha one', 'again');
        await gradeFlashcard('Alpha two', 'good');
        await gradeFlashcard('Alpha three', 'good');
        fireEvent.click(retryButton()!);
        expect(sessionIds()).toEqual(['a1']);
        first.unmount();

        dueByStudyset = { [SET_A]: [] };
        open('review');
        await act(async () => {});
        expect(screen.getByText('Alpha one')).toBeTruthy();
        expect(screen.queryByText('review.caughtUp')).toBeNull();

        await gradeFlashcard('Alpha one', 'good');
        await act(async () => {});
        expect(screen.getByRole('status').textContent).toBe('review.caughtUp');
        expect(retryButton()).toBeNull();
    });
});

describe('textbook credit', () => {
    const credit = {
        provider: 'openstax',
        title: 'Biology 2e',
        license: 'CC BY-NC-SA 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
        url: 'https://openstax.org/books/biology-2e/pages/1-introduction',
    };
    beforeEach(() => {
        vi.useFakeTimers();
        sets[SET_A].credits = [credit];
    });
    afterEach(() => {
        vi.useRealTimers();
        delete sets[SET_A].credits;
    });
    const bookLinks = (root: Element) =>
        root.querySelectorAll(`a[href="${credit.url}"]`).length;

    it.each(['flashcards', 'multiple-choice', 'matching', 'type-write'])(
        '%s shows it inside the page that scrolls',
        (mode) => {
            open(mode);
            const page = document.querySelector('[data-study-page]')!;
            expect(bookLinks(page)).toBe(1);
        }
    );

    it('review shows it on the caught-up page', async () => {
        dueByStudyset = { [SET_A]: [] };
        open('review');
        await act(async () => {});
        expect(screen.getByText('review.caughtUp')).toBeTruthy();
        expect(bookLinks(document.body)).toBe(1);
    });

    it('review shows it with the results', async () => {
        dueByStudyset = { [SET_A]: ['a1'] };
        open('review');
        await act(async () => {});
        await gradeFlashcard('Alpha one', 'good');
        expect(bookLinks(screen.getByRole('dialog'))).toBe(1);
    });
});
