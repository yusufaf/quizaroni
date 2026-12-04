import { useParams, useSearchParams, Navigate } from 'react-router-dom';
import { STUDY_MODES } from 'shared/constants';
import { readAssignmentParam } from 'shared/utilities/assignments';
import FlashcardsStudy from './FlashcardsStudy';
import MultipleChoiceStudy from './MultipleChoiceStudy';
import MatchingStudy from './MatchingStudy';
import TypeWriteStudy from './TypeWriteStudy';

const StudyMode = () => {
    const { studysetId, mode } = useParams<{
        studysetId: string;
        mode: string;
    }>();
    const [searchParams] = useSearchParams();
    const assignmentId = readAssignmentParam(searchParams);

    if (!studysetId) {
        return <Navigate to="/" replace />;
    }

    // A new set, mode or assignment remounts the view, dropping its local
    // state.
    const key = `${studysetId}:${mode}:${assignmentId ?? ''}`;
    const props = { studysetId, assignmentId };

    switch (mode) {
        case STUDY_MODES.FLASHCARDS:
            return <FlashcardsStudy key={key} {...props} />;
        case STUDY_MODES.MULTIPLE_CHOICE:
            return <MultipleChoiceStudy key={key} {...props} />;
        case STUDY_MODES.MATCHING:
            return <MatchingStudy key={key} {...props} />;
        case STUDY_MODES.TYPE_WRITE:
            return <TypeWriteStudy key={key} {...props} />;
        case STUDY_MODES.REVIEW:
            return <FlashcardsStudy key={key} {...props} reviewMode />;
        default:
            return <Navigate to={`/view/${studysetId}`} replace />;
    }
};

export default StudyMode;
