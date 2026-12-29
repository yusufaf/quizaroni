import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { useParams, useSearchParams, Navigate } from 'react-router-dom';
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
import StudyView, { isStudyMode, MODE_TITLE_KEYS } from './StudyView';
import { StudyLoading, StudyUnavailable } from './shared/StudyLoadState';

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
    const { t } = useTranslation();
    const { t: tStudy } = useTranslation('study');
    const { data, isLoading, failure } = useStudyableSet(studysetId);
    const studyset = data?.studyset;
    const filterKey = cardFilterKey(cardFilter);
    // Before the early returns, so the hook count doesn't change once the set
    // loads. Keyed on the filter's name: the filter object is new each render,
    // and the views use these cards in effect dependencies.
    useBrowserTitle(
        studyset?.title
            ? `${studyset.title} | ${tStudy(`modes.${MODE_TITLE_KEYS[mode]}.title`)}`
            : t('pageTitles.study')
    );
    const cards = useMemo(
        () =>
            studyset?.cards ? applyCardFilter(studyset.cards, cardFilter) : [],
        [studyset?.cards, filterKey]
    );

    if (isLoading) return <StudyLoading />;
    // Not in this account's library, but it may be public: the set's page
    // says, and offers to save it. A logged-out visitor can study a public
    // set, so its study link can reach someone signed in.
    if (!studyset && failure === 'notFound' && !assignmentId) {
        return <Navigate to={`/view/${studysetId}`} replace />;
    }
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
    const view = (
        <StudyView
            key={key}
            mode={mode}
            studysetId={studysetId}
            assignmentId={assignmentId}
            studyset={studyset}
            cards={cards}
            cardFilter={filterKey}
        />
    );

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
