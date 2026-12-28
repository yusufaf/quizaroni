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
    cleanup,
    fireEvent,
    render,
    screen,
} from '@testing-library/react';
import { ShortcutProvider } from 'shared/keyboard/ShortcutRegistry';
import type { Card, Studyset } from 'shared/types';
import { useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';
import MatchingStudy from './MatchingStudy';

// jsdom has no scrollIntoView.
Element.prototype.scrollIntoView = vi.fn();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('react-router-dom', () => ({
    useNavigate: () => vi.fn(),
    NavLink: ({ children }: { children: React.ReactNode }) => (
        <a href="/">{children}</a>
    ),
    Link: ({ children }: { children: React.ReactNode }) => (
        <a href="/">{children}</a>
    ),
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: undefined }),
}));
vi.mock('state/local/repositories', () => ({
    cardProgressRepository: {
        addPendingGrade: vi.fn(async () => 1),
        applyPendingGrades: vi.fn(async () => undefined),
    },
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
}));
vi.mock('state/local/sync/answerSync', () => ({
    flushPendingAnswers: vi.fn(() => Promise.resolve()),
}));
vi.mock('shared/utilities/confetti', () => ({ fireConfetti: vi.fn() }));

const SET = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const card = (cardUUID: string, term: string, definition: string) =>
    ({ cardUUID, term, definition, files: [] }) as unknown as Card;

const open = async (cards: Card[]) => {
    render(
        <ShortcutProvider>
            <MatchingStudy
                studysetId={SET}
                studyset={
                    { studysetUUID: SET, title: 'Set', cards } as Studyset
                }
                cards={cards}
                cardFilter="all"
            />
        </ShortcutProvider>
    );
    await act(async () => {});
};

const answers = () =>
    useStudySessionStore
        .getState()
        .activeSession!.answers.map((a) => [a.cardUUID, a.correct]);

const click = (text: string, index = 0) =>
    fireEvent.click(screen.getAllByText(text)[index]!);

const advance = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms);
    });

describe('MatchingStudy with cards that share text (#616)', () => {
    beforeEach(() => {
        useStudySessionStore.setState({ activeSession: null });
        useStudySettingsStore.setState({ byMode: {} });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        // Keeps the answer column in card order.
        vi.spyOn(Math, 'random').mockReturnValue(0.999);
    });

    afterEach(() => {
        cleanup();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('accepts either tile of a shared definition', async () => {
        await open([card('a', 'perro', 'dog'), card('b', 'can', 'dog')]);
        click('perro');
        click('dog', 1);
        advance(800);
        click('can');
        click('dog', 0);
        advance(800);
        expect(answers()).toEqual([
            ['a', true],
            ['b', true],
        ]);
    });

    it('accepts either tile of a shared term', async () => {
        await open([card('a', 'perro', 'dog'), card('b', 'perro', 'hound')]);
        click('perro', 0);
        click('hound');
        advance(800);
        click('perro', 1);
        click('dog');
        advance(800);
        expect(answers()).toEqual([
            ['b', true],
            ['a', true],
        ]);
    });

    it('shows the results after crossed pairs', async () => {
        const sessions = () =>
            useStudySessionStore.getState().statistics.totalSessions;
        const before = sessions();
        await open([card('a', 'perro', 'dog'), card('b', 'can', 'dog')]);
        click('perro');
        click('dog', 1);
        click('can');
        click('dog', 0);
        advance(1000);
        expect(screen.getByText('results.studyAgain')).toBeTruthy();
        expect(sessions()).toBe(before + 1);
    });

    it('refuses a pair whose card is already matched, without a miss', async () => {
        await open([
            card('a', 'perro', 'dog'),
            card('b', 'can', 'dog'),
            card('c', 'perro', 'hound'),
        ]);
        click('perro', 0);
        click('dog', 0);
        click('perro', 1);
        click('dog', 1);
        advance(800);
        expect(answers()).toEqual([['a', true]]);
        click('can');
        click('dog', 1);
        click('perro', 1);
        click('hound');
        expect(answers()).toEqual([
            ['a', true],
            ['b', true],
            ['c', true],
        ]);
    });

    it('still counts a wrong pair as a miss', async () => {
        await open([
            card('a', 'perro', 'dog'),
            card('b', 'can', 'dog'),
            card('c', 'gato', 'cat'),
        ]);
        click('perro');
        click('cat');
        advance(800);
        click('perro');
        click('dog', 1);
        click('can');
        click('dog', 0);
        click('gato');
        click('cat');
        expect(answers()).toEqual([
            ['a', false],
            ['b', true],
            ['c', false],
        ]);
    });

    it('keeps cards that differ only by their images apart', async () => {
        const flag = (cardUUID: string, definition: string) =>
            ({
                ...card(cardUUID, 'Which flag?', definition),
                files: [{ association: 'term', key: `${cardUUID}.png` }],
            }) as unknown as Card;
        await open([flag('a', 'France'), flag('b', 'Germany')]);
        click('Which flag?', 0);
        click('Germany');
        advance(800);
        expect(answers()).toEqual([]);
        click('Which flag?', 0);
        click('France');
        expect(answers()).toEqual([['a', false]]);
    });

    it('keeps a crossed match when the settings change', async () => {
        const cards = [card('a', 'perro', 'dog'), card('b', 'can', 'dog')];
        await open(cards);
        click('perro');
        click('dog', 1);
        const { activeSession, updateSettings } =
            useStudySessionStore.getState();
        act(() =>
            updateSettings(
                { ...activeSession!.settings, answerWith: 'term' },
                cards
            )
        );
        // Card a's tiles are matched, so only card b's respond.
        click('dog', 0);
        click('perro');
        expect(answers()).toEqual([['a', true]]);
        click('dog', 1);
        click('can');
        expect(answers()).toEqual([
            ['a', true],
            ['b', true],
        ]);
    });
});
