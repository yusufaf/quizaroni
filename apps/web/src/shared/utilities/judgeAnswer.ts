import type { StudySessionSettings } from 'shared/types';
import type { Mark } from './checkAnswer';

/**
 * What a typed answer earns:
 * - `note`: right, with something to look at
 * - `close`: the student decides
 */
export type Verdict = 'correct' | 'note' | 'close' | 'wrong';

type Rules = {
    difficulty: StudySessionSettings['difficulty'];
    isAssignment: boolean;
};

export const judgeAnswer = (
    mark: Mark,
    { difficulty, isAssignment }: Rules
): Verdict => {
    if (mark === 'correct' || mark === 'wrong') return mark;
    if (difficulty === 'hard') return 'wrong';
    if (mark === 'note') return 'note';
    // The teacher needs a mark, so there's nobody to ask.
    if (isAssignment) return mark === 'typo' ? 'note' : 'wrong';
    return mark === 'typo' && difficulty === 'easy' ? 'note' : 'close';
};

/** How alike a typo must be. Assignments keep the limits they always had. */
export const typoLimit = ({ difficulty, isAssignment }: Rules): number =>
    isAssignment && difficulty !== 'easy' ? 0.85 : 0.75;
