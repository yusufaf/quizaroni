import { STUDY_MODES } from 'shared/constants';
import type { Card, StudiedSet, StudyMode } from 'shared/types';
import FlashcardsStudy from './FlashcardsStudy';
import MatchingStudy from './MatchingStudy';
import MultipleChoiceStudy from './MultipleChoiceStudy';
import TypeWriteStudy from './TypeWriteStudy';

export const isStudyMode = (mode: string | undefined): mode is StudyMode =>
    (Object.values(STUDY_MODES) as string[]).includes(mode ?? '');

// Mode IDs use hyphens; the study locale keys are camelCase.
export const MODE_TITLE_KEYS = {
    flashcards: 'flashcards',
    'multiple-choice': 'multipleChoice',
    matching: 'matching',
    'type-write': 'typeWrite',
    review: 'review',
} as const satisfies Record<StudyMode, string>;

type Props = {
    mode: StudyMode;
    studysetId: string;
    studyset: StudiedSet;
    cards: Card[];
    cardFilter: string;
    assignmentId?: string;
};

/** The screen for a study mode, once its set has loaded. */
const StudyView = ({ mode, ...props }: Props) => {
    switch (mode) {
        case STUDY_MODES.FLASHCARDS:
            return <FlashcardsStudy {...props} />;
        case STUDY_MODES.MULTIPLE_CHOICE:
            return <MultipleChoiceStudy {...props} />;
        case STUDY_MODES.MATCHING:
            return <MatchingStudy {...props} />;
        case STUDY_MODES.TYPE_WRITE:
            return <TypeWriteStudy {...props} />;
        case STUDY_MODES.REVIEW:
            return <FlashcardsStudy {...props} reviewMode />;
    }
};

export default StudyView;
