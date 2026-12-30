// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fireConfetti } from 'shared/utilities/confetti';
import type { StudySessionResult } from 'shared/types';
import type { NextChapter } from 'views/Textbooks/useSetChapter';
import StudyResults, { type ReviewLeft } from './StudyResults';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: Record<string, unknown>) =>
            [key, ...Object.values(options ?? {})].join(' '),
        i18n: { language: 'en' },
    }),
}));
vi.mock('shared/utilities/confetti', () => ({ fireConfetti: vi.fn() }));

const result: StudySessionResult = {
    sessionUUID: 's1',
    studysetUUID: 'set-1',
    mode: 'review',
    totalCards: 41,
    answeredCards: 40,
    correctAnswers: 37,
    score: 3700,
    timeSpent: 60,
    accuracy: 92,
    streak: 10,
    completedAt: '2026-12-28T12:00:00.000Z',
    achievements: [],
    missedCardUUIDs: ['a', 'b', 'c'],
};
const onStudyAgain = vi.fn();
const show = (
    reviewLeft?: ReviewLeft,
    nextChapter?: NextChapter,
    session = result
) =>
    render(
        <StudyResults
            open
            result={session}
            credits={undefined}
            reviewLeft={reviewLeft}
            nextChapter={nextChapter}
            onStudyAgain={onStudyAgain}
            onRetryMissed={vi.fn()}
        />
    );
const status = () => screen.getByRole('status').textContent;
const buttons = () =>
    screen.getAllByRole('button').map((button) => button.textContent);

describe('StudyResults', () => {
    beforeEach(() => {
        navigate.mockReset();
        onStudyAgain.mockReset();
        vi.mocked(fireConfetti).mockClear();
    });
    afterEach(cleanup);

    it('keeps accuracy for answered cards but reports skips without celebrating', () => {
        show(undefined, undefined, {
            ...result,
            mode: 'flashcards',
            totalCards: 10,
            answeredCards: 1,
            correctAnswers: 1,
            accuracy: 100,
        });
        expect(screen.getByText('100%')).toBeTruthy();
        expect(screen.getByText('results.cardsSkipped 9')).toBeTruthy();
        expect(screen.getByText('results.sessionDone')).toBeTruthy();
        expect(screen.queryByText('results.outstanding')).toBeNull();
        expect(fireConfetti).not.toHaveBeenCalled();
    });

    it('celebrates a perfect session with all cards rated', () => {
        show(undefined, undefined, {
            ...result,
            mode: 'flashcards',
            totalCards: 10,
            answeredCards: 10,
            correctAnswers: 10,
            accuracy: 100,
        });
        expect(screen.getByText('results.outstanding')).toBeTruthy();
        expect(screen.queryByText(/results.cardsSkipped/)).toBeNull();
        expect(fireConfetti).toHaveBeenCalledOnce();
    });

    it('says what is left after a review and offers the next session', () => {
        show({
            dueCount: 260,
            newCount: 73,
            next: { dueCount: 40, newCount: 0 },
        });
        expect(screen.getByText('results.sessionDone')).toBeTruthy();
        expect(screen.getByText('results.cardsStudied 40')).toBeTruthy();
        expect(status()).toBe(
            'results.stillToDo review.dueCount 260, review.newCount 73'
        );
        expect(screen.queryByText('results.totalScore')).toBeNull();
        expect(buttons()).toEqual([
            'results.backToSet',
            'results.studyMissed 3',
            'results.studyMore 40review.dueCount 40',
        ]);
        fireEvent.click(screen.getByText('results.studyMore 40'));
        expect(onStudyAgain).toHaveBeenCalledOnce();
    });

    it('offers the next chapter only once nothing is left', () => {
        const nextChapter = { label: 'Next: 2. Newts', path: '/textbooks/p/2' };
        const { unmount } = show(
            {
                dueCount: 0,
                newCount: 5,
                next: { dueCount: 0, newCount: 5 },
            },
            nextChapter
        );
        expect(screen.queryByText('Next: 2. Newts')).toBeNull();
        unmount();

        show(
            {
                dueCount: 0,
                newCount: 0,
                next: { dueCount: 0, newCount: 0 },
            },
            nextChapter
        );
        fireEvent.click(screen.getByText('Next: 2. Newts'));
        expect(navigate).toHaveBeenCalledWith('/textbooks/p/2');
    });

    it('leaves out a count of zero', () => {
        show({
            dueCount: 0,
            newCount: 73,
            next: { dueCount: 0, newCount: 20 },
        });
        expect(status()).toBe('results.stillToDo review.newCount 73');
        expect(screen.getByText('results.studyMore 20')).toBeTruthy();
    });

    it('offers nothing more when all is done', () => {
        show({ dueCount: 0, newCount: 0, next: { dueCount: 0, newCount: 0 } });
        expect(status()).toBe('review.caughtUp');
        expect(buttons()).toEqual([
            'results.backToSet',
            'results.studyMissed 3',
        ]);
    });

    it('waits for the counts before offering more', () => {
        show('loading');
        expect(status()).toBe('loading');
        expect(buttons()).toEqual([
            'results.backToSet',
            'results.studyMissed 3',
        ]);
    });

    it('keeps the score and Study Again outside Review', () => {
        show();
        expect(screen.getByText('results.totalScore')).toBeTruthy();
        expect(screen.queryByRole('status')).toBeNull();
        expect(buttons()).toContain('results.studyAgain');
    });

    it('goes to the set from the button and from Escape (#763)', () => {
        show();
        fireEvent.click(screen.getByText('results.backToSet'));
        expect(navigate).toHaveBeenLastCalledWith('/view/set-1');
        navigate.mockReset();
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(navigate).toHaveBeenLastCalledWith('/view/set-1');
    });
});
