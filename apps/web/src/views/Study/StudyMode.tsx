import { useMemo } from 'react';
import { useParams, useSearchParams, Navigate } from 'react-router-dom';
import { STUDY_MODES } from 'shared/constants';
import type { StudyMode as StudyModeId } from 'shared/types';
import { readAssignmentParam } from 'shared/utilities/assignments';
import {
    ALL_CARDS,
    applyCardFilter,
    cardFilterKey,
    readCardFilter,
    type StudyCardFilter,
} from 'shared/utilities/studyCardFilter';
import { useStudyableSet } from 'state/local/hooks/useClassStudyset';
import AssignmentGate from './AssignmentGate';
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
    cardFilter: StudyCardFilter;
};

// Loads the set once for every mode, so no mode renders without cards.
const StudySetGate = ({
    studysetId,
    mode,
    assignmentId,
    cardFilter,
}: GateProps) => {
    const { data, isLoading, failure } = useStudyableSet(studysetId);
    const studyset = data?.studyset;
    const filterKey = cardFilterKey(cardFilter);
    // Before the early returns, so the hook count doesn't change once the set
    // loads. Keyed on the filter's name: the filter object is new each render,
    // and the views use these cards in effect dependencies.
    const cards = useMemo(
        () =>
            studyset?.cards ? applyCardFilter(studyset.cards, cardFilter) : [],
        [studyset?.cards, filterKey]
    );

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
    if (!cards.length) {
        return (
            <StudyUnavailable
                reason={
                    cardFilter.kind === 'starred' ? 'noStarred' : 'noCategory'
                }
                studysetId={studysetId}
            />
        );
    }

    // A new set, mode, assignment or card filter remounts the view, dropping
    // its local state.
    const key = `${studysetId}:${mode}:${assignmentId ?? ''}:${filterKey}`;
    const props = {
        studysetId,
        assignmentId,
        studyset,
        cards,
        cardFilter: filterKey,
    };

    const view = (() => {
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
    })();

    // The route stays mounted across modes, so the key gives the gate one
    // mount, and one attempts check, per mode entry.
    return assignmentId ? (
        <AssignmentGate
            key={key}
            assignmentId={assignmentId}
            studysetId={studysetId}
            mode={mode}
            setCards={studyset.cards}
            sessionCards={cards}
        >
            {view}
        </AssignmentGate>
    ) : (
        view
    );
};

const StudyMode = () => {
    const { studysetId, mode } = useParams<{
        studysetId: string;
        mode: string;
    }>();
    const [searchParams] = useSearchParams();
    const assignmentId = readAssignmentParam(searchParams);
    // Assignment sessions always study the whole set: the teacher's accuracy
    // is per session, so a subset would overstate it.
    const cardFilter = assignmentId ? ALL_CARDS : readCardFilter(searchParams);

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
            cardFilter={cardFilter}
        />
    );
};

export default StudyMode;
