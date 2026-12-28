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
import { SCORING } from 'shared/constants';
import { completeAnswerSession, enqueueAnswer } from 'state/local/answerQueue';
import MatchingStudy from './MatchingStudy';

// jsdom has no scrollIntoView.
Element.prototype.scrollIntoView = vi.fn();

vi.mock('react-i18next', () => {
    const labels: Record<string, (o: Record<string, unknown>) => string> = {
        'matching.time': (o) => `Time ${o.time}`,
        'matching.round': (o) => `Round ${o.round} of ${o.total}`,
        'matching.matched': (o) => `Matched ${o.matched}/${o.total}`,
    };
    const t = (k: string, o: Record<string, unknown> = {}) =>
        labels[k]?.(o) ?? k;
    return { useTranslation: () => ({ t }) };
});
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

const open = async (
    cards: Card[],
    {
        setCards = cards,
        cardFilter = 'all',
        assignmentId,
    }: { setCards?: Card[]; cardFilter?: string; assignmentId?: string } = {}
) => {
    const view = render(
        <ShortcutProvider>
            <MatchingStudy
                studysetId={SET}
                studyset={
                    {
                        studysetUUID: SET,
                        title: 'Set',
                        cards: setCards,
                    } as Studyset
                }
                cards={cards}
                cardFilter={cardFilter}
                assignmentId={assignmentId}
            />
        </ShortcutProvider>
    );
    await act(async () => {});
    return view;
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

describe('MatchingStudy rounds (#618)', () => {
    const numbered = (count: number) =>
        Array.from({ length: count }, (_, i) =>
            card(`card-${i + 1}`, `term ${i + 1}`, `def ${i + 1}`)
        );
    const session = () => useStudySessionStore.getState().activeSession!;
    const answered = () => session().answers.map((a) => a.cardUUID);
    const boardTerms = () =>
        screen.getAllByText(/^term \d+$/).map((tile) => tile.textContent!);

    const matchPair = (term: string) => {
        click(term);
        click(term.replace('term', 'def'));
    };
    // Matches the first `count` pairs left on the board.
    const play = (count = Infinity) => {
        const matched = new Set(answered());
        boardTerms()
            .filter((term) => !matched.has(term.replace('term ', 'card-')))
            .slice(0, count)
            .forEach(matchPair);
    };
    const playRound = () => {
        play();
        advance(600);
    };

    const { endSession } = useStudySessionStore.getState();
    const ended = vi.fn(endSession);
    const result = () => ended.mock.results.at(-1)!.value!;

    beforeEach(() => {
        ended.mockClear();
        vi.mocked(enqueueAnswer).mockClear();
        vi.mocked(completeAnswerSession).mockClear();
        useStudySessionStore.setState({
            activeSession: null,
            endSession: ended,
        });
        useStudySettingsStore.setState({ byMode: {} });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        // Keeps the cards and the answer column in order.
        vi.spyOn(Math, 'random').mockReturnValue(0.999);
    });

    afterEach(() => {
        cleanup();
        useStudySessionStore.setState({ endSession });
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('deals every card once, eight pairs at a time', async () => {
        await open(numbered(20));
        expect(boardTerms()).toHaveLength(8);
        playRound();
        expect(boardTerms()).toHaveLength(8);
        playRound();
        expect(boardTerms()).toHaveLength(4);
        play();
        expect(new Set(answered()).size).toBe(20);
        expect(answered()).toHaveLength(20);
        advance(1000);
        expect(ended).toHaveBeenCalledTimes(1);
        expect(result()).toMatchObject({ totalCards: 20, correctAnswers: 20 });
    });

    it('moves on after a short pause and keeps counting', async () => {
        await open(numbered(20));
        play();
        expect(screen.getByText('Matched 8/20')).toBeTruthy();
        advance(599);
        expect(boardTerms()).toContain('term 1');
        advance(1);
        expect(boardTerms()).not.toContain('term 1');
        expect(boardTerms()).toContain('term 9');
        play(1);
        expect(screen.getByText('Matched 9/20')).toBeTruthy();
        advance(1000);
        expect(ended).not.toHaveBeenCalled();
    });

    it('keeps a miss from an earlier round in the results', async () => {
        await open(numbered(10));
        click('term 1');
        click('def 2');
        advance(800);
        playRound();
        play();
        advance(1000);
        expect(result().missedCardUUIDs).toEqual(['card-1', 'card-2']);
        expect(result().correctAnswers).toBe(8);
    });

    it('plays a set smaller than a round on one board', async () => {
        await open(numbered(3));
        expect(boardTerms()).toHaveLength(3);
        expect(screen.queryByText(/^Round/)).toBeNull();
        play();
        advance(999);
        expect(ended).not.toHaveBeenCalled();
        advance(1);
        expect(ended).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('status', { hidden: true }).textContent).toBe(
            ''
        );
    });

    describe('leaving and coming back', () => {
        it('resumes the round being played', async () => {
            const cards = numbered(20);
            const view = await open(cards);
            playRound();
            play(2);
            view.unmount();
            await open(cards);
            expect(boardTerms()[0]).toBe('term 9');
            expect(screen.getByText('Matched 10/20')).toBeTruthy();
            playRound();
            play();
            expect(new Set(answered()).size).toBe(20);
            advance(1000);
            expect(result().correctAnswers).toBe(20);
        });

        it('opens the next round when left between rounds', async () => {
            const cards = numbered(20);
            const view = await open(cards);
            play();
            view.unmount();
            await open(cards);
            expect(boardTerms()[0]).toBe('term 9');
        });

        it('shows the results when left just before them', async () => {
            const cards = numbered(3);
            const view = await open(cards);
            play();
            view.unmount();
            advance(1000);
            expect(ended).not.toHaveBeenCalled();
            await open(cards);
            advance(1000);
            expect(ended).toHaveBeenCalledTimes(1);
            expect(screen.getByText('results.studyAgain')).toBeTruthy();
        });

        it('starts over when the set gained a card meanwhile', async () => {
            const view = await open(numbered(3));
            play();
            const { sessionId } = session();
            view.unmount();
            await open(numbered(4));
            advance(1000);
            expect(ended).not.toHaveBeenCalled();
            expect(session().sessionId).not.toBe(sessionId);
            expect(session().answers).toEqual([]);
        });
    });

    describe('timer', () => {
        beforeEach(() => {
            vi.useRealTimers();
            vi.useFakeTimers({
                toFake: [
                    'setTimeout',
                    'clearTimeout',
                    'setInterval',
                    'clearInterval',
                    'Date',
                ],
            });
        });

        it('runs on across matches and rounds', async () => {
            await open(numbered(20));
            for (let i = 0; i < 10; i++) {
                advance(900);
                play(1);
            }
            expect(answered()).toHaveLength(10);
            expect(screen.getByText('Time 0:09')).toBeTruthy();
        });

        it('goes on from the start of a resumed game', async () => {
            const cards = numbered(20);
            const view = await open(cards);
            play(1);
            view.unmount();
            advance(90_000);
            await open(cards);
            expect(screen.getByText('Time 1:30')).toBeTruthy();
        });

        it('starts at zero when nothing was matched before leaving', async () => {
            const cards = numbered(20);
            const view = await open(cards);
            const { sessionId } = session();
            view.unmount();
            advance(90_000);
            await open(cards);
            expect(screen.getByText('Time 0:00')).toBeTruthy();
            expect(session().sessionId).toBe(sessionId);
            play(1);
            expect(session().score).toBe(
                SCORING.CORRECT_ANSWER + SCORING.TIME_BONUS_MAX
            );
        });

        it('starts at zero after leaving from the results', async () => {
            const cards = numbered(3);
            const view = await open(cards);
            play();
            advance(1000);
            expect(ended).toHaveBeenCalledTimes(1);
            view.unmount();
            advance(60_000);
            await open(cards);
            expect(screen.getByText('Time 0:00')).toBeTruthy();
        });

        it('starts a new game when the results are closed', async () => {
            await open(numbered(10));
            playRound();
            play();
            advance(1000);
            advance(60_000);
            fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
            expect(screen.getByText('Time 0:00')).toBeTruthy();
            expect(screen.getByText('Round 1 of 2')).toBeTruthy();
            expect(screen.getByText('Matched 0/10')).toBeTruthy();
            expect(Date.parse(session().startTime)).toBe(Date.now());
        });
    });

    it('deals every card once when Shuffle is switched on midway', async () => {
        const cards = numbered(20);
        await open(cards);
        const { settings } = session();
        const { updateSettings } = useStudySessionStore.getState();
        act(() => updateSettings({ ...settings, shuffleCards: false }, cards));
        playRound();
        play(2);
        vi.mocked(Math.random).mockReturnValue(0);
        const before = session().cards;
        act(() => updateSettings({ ...settings, shuffleCards: true }, cards));
        expect(session().cards).not.toEqual(before);
        expect(boardTerms()).toHaveLength(8);
        playRound();
        play();
        expect(new Set(answered()).size).toBe(20);
        expect(answered()).toHaveLength(20);
    });

    it('still moves on when the settings change between rounds', async () => {
        const cards = numbered(20);
        await open(cards);
        play();
        act(() =>
            useStudySessionStore
                .getState()
                .updateSettings(
                    { ...session().settings, answerWith: 'term' },
                    cards
                )
        );
        advance(600);
        expect(boardTerms()).toContain('term 9');
        advance(600);
        expect(boardTerms()).toContain('term 9');
        expect(answered()).toHaveLength(8);
    });

    it('starts Study Again at the first round', async () => {
        await open(numbered(10));
        playRound();
        play();
        advance(1000);
        fireEvent.click(screen.getByText('results.studyAgain'));
        expect(screen.getByText('Round 1 of 2')).toBeTruthy();
        expect(screen.getByText('Matched 0/10')).toBeTruthy();
        expect(boardTerms()[0]).toBe('term 1');
    });

    it('deals only the starred cards', async () => {
        const setCards = numbered(20);
        await open(setCards.slice(5, 15), { setCards, cardFilter: 'starred' });
        playRound();
        play();
        expect(answered()).toEqual(
            setCards.slice(5, 15).map((c) => c.cardUUID)
        );
        advance(1000);
        expect(result().totalCards).toBe(10);
    });

    it('hands in an assignment once, after the last round', async () => {
        await open(numbered(20), { assignmentId: 'assignment-1' });
        playRound();
        playRound();
        play();
        expect(enqueueAnswer).toHaveBeenCalledTimes(20);
        expect(completeAnswerSession).not.toHaveBeenCalled();
        advance(1000);
        expect(completeAnswerSession).toHaveBeenCalledTimes(1);
    });

    it('credits cards that share text in different rounds', async () => {
        const cards = numbered(10);
        cards[8] = card('card-9', 'term 9', 'def 1');
        await open(cards);
        playRound();
        click('term 9');
        click('def 1');
        play();
        expect(answers()).toEqual(cards.map((c) => [c.cardUUID, true]));
    });

    it('shows and announces the round', async () => {
        const status = () =>
            screen.getByRole('status', { hidden: true }).textContent;
        await open(numbered(20));
        expect(screen.getByText('Round 1 of 3')).toBeTruthy();
        expect(status()).toBe('');
        advance(500);
        expect(status()).toBe('Round 1 of 3');
        playRound();
        expect(screen.getByText('Round 2 of 3')).toBeTruthy();
        expect(status()).toBe('');
        advance(500);
        expect(status()).toBe('Round 2 of 3');
    });
});
