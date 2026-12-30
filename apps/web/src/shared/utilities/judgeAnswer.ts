import type { StudySessionSettings } from 'shared/types';
import type { Mark } from './checkAnswer';

/**
 * What a typed answer earns:
 * - `note`: right, with something to look at
 * - `close`: the student decides
 */
export type Verdict = 'correct' | 'note' | 'close' | 'wrong';

/**
 * An assignment needs a mark without asking, so a close answer there counts
 * from a set likeness to the card's, given as `assignmentLikeness`.
 */
export const judgeAnswer = (
    mark: Mark,
    difficulty: StudySessionSettings['difficulty'],
    assignmentLikeness?: number
): Verdict => {
    if (mark === 'correct' || mark === 'wrong') return mark;
    if (difficulty === 'hard') return 'wrong';
    if (mark === 'note') return 'note';
    if (assignmentLikeness !== undefined) {
        const enough = difficulty === 'easy' ? 0.75 : 0.85;
        return assignmentLikeness >= enough ? 'note' : 'wrong';
    }
    return mark === 'typo' && difficulty === 'easy' ? 'note' : 'close';
};
