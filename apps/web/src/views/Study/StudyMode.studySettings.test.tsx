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
import StudyMode from './StudyMode';
import { ShortcutProvider } from 'shared/keyboard/ShortcutRegistry';
import { useGlobalKeyListener } from 'shared/keyboard/useGlobalKeyListener';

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

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => vi.fn(),
    useParams: () => routeParams,
    useSearchParams: () => [routeSearch, vi.fn()],
    Navigate: () => null,
    Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
    NavLink: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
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
        getDueForStudyset: vi.fn(async (id: string) =>
            (dueByStudyset[id] ?? []).map((cardUUID) => ({ cardUUID }))
        ),
        upsert: vi.fn(async () => undefined),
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
}));
vi.mock('state/local/sync/answerSync', () => ({
    flushPendingAnswers: vi.fn(() => Promise.resolve()),
    syncPendingAnswers: vi.fn(() => Promise.resolve()),
}));
vi.mock('shared/utilities/confetti', () => ({ fireConfetti: vi.fn() }));

const active = () => useStudySessionStore.getState().activeSession;
const totalSessions = () =>
    useStudySessionStore.getState().statistics.totalSessions;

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

        expect(screen.getByText('typeWriteStudy.feedbackIncorrect')).toBeTruthy();
        expect(active()?.answers).toHaveLength(1);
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
