// @vitest-environment jsdom
import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from 'vite-plus/test';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';
import type { StudyableSet } from 'state/local/hooks/useClassStudyset';
import StudyMode from './StudyMode';
import { ShortcutProvider } from 'shared/keyboard/ShortcutRegistry';

const ui = () => (
    <ShortcutProvider>
        <StudyMode />
    </ShortcutProvider>
);

const SET = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const MODES = [
    'flashcards',
    'multiple-choice',
    'matching',
    'type-write',
    'review',
];

const card = (id: string, term: string) => ({
    cardUUID: id,
    term,
    definition: `${term} def`,
    files: [],
});

const withCards = (cards: ReturnType<typeof card>[]): StudyableSet =>
    ({
        data: { studyset: { studysetUUID: SET, title: 'Set', cards } },
        isLoading: false,
        source: 'owned',
    }) as unknown as StudyableSet;

let routeParams: { studysetId: string; mode: string } = {
    studysetId: SET,
    mode: 'flashcards',
};
let studyable: StudyableSet = { isLoading: true, source: null };
let due: string[] = [];
let studied: string[] = [];

vi.mock('views/Textbooks/useSetChapter', () => ({
    useNextChapter: () => undefined,
}));
vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => vi.fn(),
    useParams: () => routeParams,
    useSearchParams: () => [new URLSearchParams(), vi.fn()],
    Navigate: () => null,
    Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
        <a href={to}>{children}</a>
    ),
    NavLink: ({ children }: { children: React.ReactNode }) => (
        <a href="/">{children}</a>
    ),
}));
vi.mock('state/local/hooks/useClassStudyset', () => ({
    useStudyableSet: () => studyable,
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: undefined }),
}));
vi.mock('state/local/repositories', () => ({
    cardProgressRepository: {
        getByCard: vi.fn(async () => undefined),
        getReviewState: vi.fn(async () => ({
            due: new Set(due),
            studied: new Set(studied),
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

const open = (mode: string) => {
    routeParams = { studysetId: SET, mode };
    return render(ui());
};
const linkTo = (name: string) =>
    screen.getByRole('link', { name }).getAttribute('href');

describe('StudyMode load states (#396)', () => {
    const track = vi.fn();

    beforeEach(() => {
        cleanup();
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        due = [];
        studied = [];
        track.mockReset();
        vi.stubGlobal('umami', { track });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('shows a progress bar while the set loads', () => {
        studyable = { isLoading: true, source: null };
        open('flashcards');
        expect(
            screen.getByRole('progressbar', { name: 'loading' })
        ).toBeTruthy();
        expect(screen.queryByText('loading')).toBeNull();
    });

    it.each(MODES)('%s: a missing set says so and links home', (mode) => {
        studyable = { isLoading: false, source: null, failure: 'notFound' };
        open(mode);
        expect(
            screen.getByRole('heading', { name: 'unavailable.notFound.title' })
        ).toBeTruthy();
        expect(linkTo('unavailable.home')).toBe('/');
        expect(useStudySessionStore.getState().activeSession).toBeNull();
    });

    it('a failed load links back to the set', () => {
        studyable = { isLoading: false, source: null, failure: 'failed' };
        open('flashcards');
        expect(
            screen.getByRole('heading', { name: 'unavailable.failed.title' })
        ).toBeTruthy();
        expect(linkTo('results.backToSet')).toBe(`/view/${SET}`);
    });

    it.each(MODES)(
        '%s: an empty set says so and links back to the set',
        (mode) => {
            studyable = withCards([]);
            open(mode);
            expect(
                screen.getByRole('heading', { name: 'unavailable.empty.title' })
            ).toBeTruthy();
            expect(linkTo('results.backToSet')).toBe(`/view/${SET}`);
            expect(useStudySessionStore.getState().activeSession).toBeNull();
            expect(track).not.toHaveBeenCalled();
        }
    );

    it('no data and no failure counts as failed', () => {
        studyable = { isLoading: false, source: null };
        open('flashcards');
        expect(
            screen.getByRole('heading', { name: 'unavailable.failed.title' })
        ).toBeTruthy();
    });

    it('review with only deleted cards due shows caught up', async () => {
        studyable = withCards([
            card('a1', 'Alpha one'),
            card('a2', 'Alpha two'),
        ]);
        due = ['gone'];
        studied = ['a1', 'a2', 'gone'];
        open('review');
        expect(await screen.findByText('review.caughtUp')).toBeTruthy();
        expect(track).not.toHaveBeenCalled();
    });

    it('a set with cards still starts the mode', async () => {
        studyable = withCards([card('a1', 'Alpha one')]);
        open('flashcards');
        expect(await screen.findByText('Alpha one')).toBeTruthy();
    });

    // study-started waits for the first answer (#582).
    it.each(MODES)(
        '%s: opening a set with cards sends no study-started before an answer',
        async (mode) => {
            studyable = withCards([card('a1', 'Alpha one')]);
            if (mode === 'review') {
                due = ['a1'];
                studied = ['a1'];
            }
            open(mode);
            // Review starts only after its due list loads.
            await waitFor(() =>
                expect(
                    useStudySessionStore.getState().activeSession
                ).not.toBeNull()
            );
            expect(track).not.toHaveBeenCalled();
        }
    );
});
