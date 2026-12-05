import { useParams, useSearchParams, Navigate } from 'react-router-dom';
import { STUDY_MODES } from 'shared/constants';
import type { StudyMode as StudyModeId } from 'shared/types';
import { readAssignmentParam } from 'shared/utilities/assignments';
import { useStudyableSet } from 'state/local/hooks/useClassStudyset';
import FlashcardsStudy from './FlashcardsStudy';
import MultipleChoiceStudy from './MultipleChoiceStudy';
import MatchingStudy from './MatchingStudy';
import TypeWriteStudy from './TypeWriteStudy';
import { StudyLoading, StudyUnavailable } from './shared/StudyLoadState';

const isStudyMode = (mode: string | undefined): mode is StudyModeId =>
    (Object.values(STUDY_MODES) as string[]).includes(mode ?? '');

type GateProps = {
    studysetId: string;
    mode: StudyModeId;
    assignmentId?: string;
};

// Loads the set once for every mode, so no mode renders without cards.
const StudySetGate = ({ studysetId, mode, assignmentId }: GateProps) => {
    const { data, isLoading, failure } = useStudyableSet(studysetId);
    const studyset = data?.studyset;

    if (isLoading) return <StudyLoading />;
    if (!studyset) {
        return (
            <StudyUnavailable
                reason={failure ?? 'failed'}
                studysetId={studysetId}
            />
        );
    }
    if (!studyset.cards?.length) {
        return <StudyUnavailable reason="empty" studysetId={studysetId} />;
    }

    // A new set, mode or assignment remounts the view, dropping its local
    // state.
    const key = `${studysetId}:${mode}:${assignmentId ?? ''}`;
    const props = { studysetId, assignmentId, studyset };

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
    }
};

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
    if (!isStudyMode(mode)) {
        return <Navigate to={`/view/${studysetId}`} replace />;
    }

    return (
        <StudySetGate
            studysetId={studysetId}
            mode={mode}
            assignmentId={assignmentId}
        />
    );
};

export default StudyMode;
