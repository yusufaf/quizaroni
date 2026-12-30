// @vitest-environment jsdom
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
    waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { StudiedSet } from 'shared/types';
import { ShortcutProvider } from 'shared/keyboard/ShortcutRegistry';
import { useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';
import TypeWriteStudy from './TypeWriteStudy';

// jsdom has no scrollIntoView.
Element.prototype.scrollIntoView = vi.fn();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
// The real ones keep saving after a test ends.
const addPendingGrade = vi.hoisted(() => vi.fn(async () => 1));
vi.mock('state/local/repositories', () => ({
    cardProgressRepository: {
        addPendingGrade,
        applyPendingGrades: vi.fn(async () => undefined),
    },
}));
vi.mock('state/local/repositories/GamificationRepository', () => ({
    gamificationRepository: {
        getState: vi.fn(async () => undefined),
        saveState: vi.fn(async () => undefined),
        getCustomAchievements: vi.fn(async () => []),
    },
}));
vi.mock('state/local/sync/gamificationSync', () => ({
    pushGamificationToServer: vi.fn(async () => null),
    mergeGamificationFromUser: vi.fn((local) => local),
}));
vi.mock('state/local/sync/cardProgressSync', () => ({
    ensureCardProgressPulled: vi.fn(async () => undefined),
}));
vi.mock('state/local/answerQueue', () => ({
    enqueueAnswer: vi.fn(async () => undefined),
    completeAnswerSession: vi.fn(async () => undefined),
}));
vi.mock('state/local/sync/answerSync', () => ({
    flushPendingAnswers: vi.fn(async () => undefined),
}));
vi.mock('shared/utilities/confetti', () => ({ fireConfetti: vi.fn() }));

const SET = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const makeSet = (definitions: string[]) =>
    ({
        studysetUUID: SET,
        title: 'Math',
        cards: definitions.map((definition, i) => ({
            cardUUID: `card-${i}`,
            term: `term ${i}`,
            definition,
            notes: [],
        })),
    }) as unknown as StudiedSet;

const SPANISH = {
    studysetUUID: SET,
    title: 'Spanish',
    metadata: { termLanguage: 'es', definitionLanguage: 'en' },
    cards: [
        ['la mesa', 'table'],
        ['aburrida', 'boring'],
        ['Buenos días', 'Good morning'],
        ['el pollo', 'chicken'],
    ].map(([term, definition], i) => ({
        cardUUID: `card-${i}`,
        term,
        definition,
        notes: [],
    })),
} as unknown as StudiedSet;

const show = (definitions: string[], assignmentId?: string) =>
    showSet(makeSet(definitions), assignmentId);
const showSet = (studyset: StudiedSet, assignmentId?: string) => {
    return render(
        <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter>
                <ShortcutProvider>
                    <TypeWriteStudy
                        studysetId={SET}
                        studyset={studyset}
                        cards={studyset.cards}
                        cardFilter=""
                        assignmentId={assignmentId}
                    />
                </ShortcutProvider>
            </MemoryRouter>
        </QueryClientProvider>
    );
};
const session = () => useStudySessionStore.getState().activeSession;
const button = (name: string) =>
    screen.findByRole('button', { name: `typeWriteStudy.${name}` });
const field = () =>
    screen.getByLabelText<HTMLTextAreaElement>('typeWriteStudy.answerLabel');
const press = (key: string, init = {}) =>
    fireEvent.keyDown(field(), { key, ...init });
const answerNow = (value: string) => {
    fireEvent.change(field(), { target: { value } });
    press('Enter');
};
const answer = async (value: string) => {
    await screen.findByRole('button', { name: 'actions.submitAnswer' });
    answerNow(value);
};
const click = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));
const grades = () =>
    (addPendingGrade.mock.calls as unknown as [{ grade: string }][]).map(
        ([{ grade }]) => grade
    );

// The first load is slow, and shouldn't count against a test's time limit.
beforeAll(() => import('components/CardText/renderMath'), 30_000);
beforeEach(() => {
    localStorage.clear();
    addPendingGrade.mockClear();
    useStudySessionStore.setState({ activeSession: null });
    useStudySettingsStore.setState({ byMode: {}, directionBySet: {} });
    vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}', { status: 401 })))
    );
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('marking an answer with math yourself', () => {
    it.each([undefined, 'assignment-1'])(
        'records one answer for each card (assignment: %s)',
        async (assignmentId) => {
            show(['\\(x^2\\)', '\\(x^3\\)', '\\(x^4\\)'], assignmentId);
            fireEvent.click(await button('showAnswer'));
            // Nothing is recorded, and Enter doesn't skip the card.
            fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
            expect(session()).toMatchObject({
                answers: [],
                currentCardIndex: 0,
            });
            expect(document.activeElement?.getAttribute('aria-label')).toBe(
                'typeWriteStudy.correctAnswer'
            );

            const first = session()!.cards[0]!.cardUUID;
            fireEvent.click(await button('wasRight'));
            expect(session()?.answers).toMatchObject([
                { cardUUID: first, correct: true },
            ]);
            expect(session()?.score).toBeGreaterThan(0);
            await waitFor(() => expect(session()?.currentCardIndex).toBe(1));

            fireEvent.click(await button('showAnswer'));
            fireEvent.click(await button('wasWrong'));
            expect(session()?.answers.map((a) => a.correct)).toEqual([
                true,
                false,
            ]);
            expect(grades()).toEqual(['good', 'again']);
        }
    );

    it('never shows the next answer before it is asked for', async () => {
        show(['\\(x^2\\)', '\\(x^3\\)']);
        fireEvent.click(await button('showAnswer'));
        const mark = await button('wasRight');
        const focused: Element[] = [];
        document.addEventListener('focusin', (e) =>
            focused.push(e.target as Element)
        );
        fireEvent.click(mark);
        await waitFor(() => expect(session()?.currentCardIndex).toBe(1));
        await button('showAnswer');
        expect(focused).toEqual([]);
    });

    it('shows the answer on Enter and keeps what was typed', async () => {
        show(['\\(x^2\\)', '\\(x^3\\)']);
        await button('showAnswer');
        fireEvent.change(field(), { target: { value: 'x squared' } });
        fireEvent.keyDown(field(), {
            key: 'Enter',
            shiftKey: true,
        });
        expect(
            screen.queryByRole('button', { name: 'typeWriteStudy.wasRight' })
        ).toBeNull();
        fireEvent.keyDown(field(), { key: 'Enter' });
        fireEvent.click(await button('wasRight'));
        expect(session()?.answers[0]).toMatchObject({ answer: 'x squared' });
    });

    it.each(['costs $5', '\\(\\frac{1}\\)'])(
        'still checks what is typed when the answer is %s',
        async (definition) => {
            show([definition, definition]);
            await screen.findByRole('button', { name: 'actions.submitAnswer' });
            expect(
                screen.queryByRole('button', {
                    name: 'typeWriteStudy.showAnswer',
                })
            ).toBeNull();
            fireEvent.change(field(), { target: { value: definition } });
            fireEvent.click(
                screen.getByRole('button', { name: 'actions.submitAnswer' })
            );
            expect(session()?.answers[0]).toMatchObject({ correct: true });
        }
    );
});

describe('the result of a typed answer', () => {
    it('saves a wrong answer once, on the way to the next card', async () => {
        show(['alpha', 'alpha', 'alpha']);
        await answer('nothing like it');
        expect(
            screen.getByText('typeWriteStudy.feedbackIncorrect')
        ).toBeTruthy();
        expect(screen.getByText('alpha')).toBeTruthy();
        expect(session()?.answers).toEqual([]);

        // It keeps what was typed, and holding Enter doesn't skip the result.
        fireEvent.change(field(), { target: { value: 'something else' } });
        expect(field().value).toBe('nothing like it');
        press('Enter', { repeat: true });
        expect(session()?.currentCardIndex).toBe(0);

        press('Enter');
        expect(session()).toMatchObject({
            currentCardIndex: 1,
            answers: [{ correct: false, answer: 'nothing like it' }],
        });
        expect(grades()).toEqual(['again']);
        expect(field().value).toBe('');
    });

    it('counts a wrong answer as right when the student says so', async () => {
        show(['alpha', 'alpha', 'alpha']);
        await answer('nothing like it');
        click('typeWriteStudy.wasRight');
        expect(session()).toMatchObject({
            currentCardIndex: 1,
            answers: [{ correct: true }],
            streak: 1,
        });
        expect(session()?.score).toBeGreaterThan(0);
        expect(document.activeElement).toBe(field());

        await answer('alpha');
        expect(grades()).toEqual(['good', 'easy']);
    });

    it('takes "I don\'t know" as wrong, with nothing to dispute', async () => {
        show(['alpha', 'alpha']);
        await screen.findByRole('button', { name: 'actions.submitAnswer' });
        click('typeWriteStudy.dontKnow');
        expect(screen.getByText('alpha')).toBeTruthy();
        expect(session()?.answers).toMatchObject([{ correct: false }]);
        expect(
            screen.queryByRole('button', { name: 'typeWriteStudy.wasRight' })
        ).toBeNull();
        click('actions.nextCard');
        expect(session()?.answers).toHaveLength(1);
        expect(session()?.currentCardIndex).toBe(1);
        expect(
            screen.getByRole('button', { name: 'actions.submitAnswer' })
        ).toBeTruthy();
    });

    it('never saves a second answer after leaving and coming back', async () => {
        show(['alpha', 'alpha']);
        await screen.findByRole('button', { name: 'actions.submitAnswer' });
        click('typeWriteStudy.dontKnow');
        cleanup();
        show(['alpha', 'alpha']);
        await waitFor(() => expect(session()?.currentCardIndex).toBe(1));
        click('typeWriteStudy.dontKnow');
        cleanup();
        show(['alpha', 'alpha']);
        // Both cards are done, so what's left is the results.
        expect(await screen.findByText('results.studyAgain')).toBeTruthy();
        expect(grades()).toEqual(['again', 'again']);
    });

    it("saves an assignment's mark at once and never lets it change", async () => {
        show(['alpha', 'alpha'], 'assignment-1');
        await answer('nothing like it');
        expect(session()?.answers).toMatchObject([{ correct: false }]);
        expect(
            screen.queryByRole('button', { name: 'typeWriteStudy.wasRight' })
        ).toBeNull();
        press('Enter');
        expect(session()?.answers).toHaveLength(1);
        expect(session()?.currentCardIndex).toBe(1);
    });

    it.each([
        [true, 'alpha', 1],
        [false, 'alpha', 0],
        [true, 'nothing like it', 0],
    ])(
        'with Auto-Advance %s, typing "%s" ends on card %i',
        async (autoAdvance, typed, index) => {
            useStudySettingsStore.setState({
                byMode: { 'type-write': { autoAdvance } },
            } as never);
            show(['alpha', 'alpha', 'alpha']);
            await screen.findByRole('button', { name: 'actions.submitAnswer' });
            vi.useFakeTimers();
            answerNow(typed);
            act(() => {
                vi.advanceTimersByTime(10_000);
            });
            vi.useRealTimers();
            expect(session()?.currentCardIndex).toBe(index);
        }
    );

    it('leaves Enter to the keyboard while it is composing', async () => {
        show(['alpha', 'alpha']);
        await screen.findByRole('button', { name: 'actions.submitAnswer' });
        fireEvent.change(field(), { target: { value: 'alpha' } });
        press('Enter', { isComposing: true });
        // Safari's
        press('Enter', { keyCode: 229 });
        expect(session()?.answers).toEqual([]);
        press('Enter');
        expect(session()?.answers).toHaveLength(1);
    });

    it('counts an accepted answer in the results of the last card', async () => {
        show(['alpha']);
        await answer('nothing like it');
        expect(
            screen.getByRole('button', { name: 'actions.finish' })
        ).toBeTruthy();
        click('typeWriteStudy.wasRight');
        expect(await screen.findByText('100%')).toBeTruthy();
        expect(
            screen.queryByRole('button', { name: /studyMissed/ })
        ).toBeNull();
    });
});

describe('a set in two languages', () => {
    const showSpanish = async (
        difficulty: string,
        answerWith = 'term',
        assignmentId?: string
    ) => {
        useStudySettingsStore.setState({
            byMode: {
                'type-write': {
                    difficulty,
                    shuffleCards: false,
                    autoAdvance: false,
                },
            },
            directionBySet: { [SET]: answerWith },
        } as never);
        showSet(SPANISH, assignmentId);
        await screen.findByRole('button', { name: 'actions.submitAnswer' });
    };
    const direction = () =>
        screen.getByRole('button', { name: 'typeWriteStudy.switchDirection' });

    it('accepts a missing article with a note, graded Good at best', async () => {
        await showSpanish('medium');
        answerNow('mesa');
        expect(screen.getByText('typeWriteStudy.noteInFull')).toBeTruthy();
        expect(session()?.answers).toMatchObject([{ correct: true }]);
        expect(grades()).toEqual(['good']);
    });

    it.each([
        ['1', true, 'good'],
        ['2', false, 'again'],
    ])(
        'lets the student decide on a close answer with %s',
        async (key, correct, grade) => {
            await showSpanish('medium');
            answerNow('la mesa');
            press('Enter');
            addPendingGrade.mockClear();

            answerNow('aburrido');
            expect(
                screen.getByText('typeWriteStudy.feedbackClose')
            ).toBeTruthy();
            press('Enter');
            press(key, { repeat: true });
            press(key, { ctrlKey: true });
            expect(session()?.currentCardIndex).toBe(1);
            expect(session()?.answers).toHaveLength(1);

            press(key);
            expect(session()?.currentCardIndex).toBe(2);
            expect(session()?.answers[1]).toMatchObject({
                correct,
                answer: 'aburrido',
            });
            expect(grades()).toEqual([grade]);
        }
    );

    it('types digits as usual until there is something to decide', async () => {
        await showSpanish('medium');
        press('1');
        expect(session()?.answers).toEqual([]);
        answerNow('nothing like it');
        press('1');
        expect(session()?.currentCardIndex).toBe(0);
    });

    it('marks a close answer in an assignment by itself', async () => {
        await showSpanish('medium', 'definition', 'assignment-1');
        answerNow('tabel');
        // One slip in five letters is 80% alike, and Medium asks for 85%.
        expect(session()?.answers).toMatchObject([{ correct: false }]);
        expect(screen.queryByText('typeWriteStudy.feedbackClose')).toBeNull();
        expect(
            screen.queryByRole('button', { name: 'typeWriteStudy.wasRight' })
        ).toBeNull();
    });

    it('switches direction from the next card, for this set only', async () => {
        await showSpanish('medium', 'definition');
        expect(field().lang).toBe('en');
        fireEvent.click(direction());
        expect(field().lang).toBe('en');
        expect(screen.getByText('typeWriteStudy.startsNextCard')).toBeTruthy();
        answerNow('table');
        press('Enter');
        expect(field().lang).toBe('es');
        expect(screen.queryByText('typeWriteStudy.startsNextCard')).toBeNull();
        const { byMode, directionBySet } = useStudySettingsStore.getState();
        expect(directionBySet).toEqual({ [SET]: 'term' });
        expect(byMode['type-write']?.answerWith).toBe('definition');
    });

    it('types an accented letter at the cursor', async () => {
        await showSpanish('medium');
        fireEvent.change(field(), { target: { value: 'Buenos das' } });
        field().setSelectionRange(8, 8);
        click('í');
        expect(field().value).toBe('Buenos días');
        expect(field().selectionStart).toBe(9);
        // Deleting it again reaches the app too.
        fireEvent.change(field(), { target: { value: 'Buenos das' } });
        expect(field().value).toBe('Buenos das');
    });
});
