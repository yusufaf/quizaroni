import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Navigate,
    useLocation,
    useParams,
    useSearchParams,
} from 'react-router-dom';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { STUDY_MODES } from 'shared/constants';
import type { StudyMode } from 'shared/types';
import { readAssignmentParam } from 'shared/utilities/assignments';
import { toStudiedSet } from 'shared/utilities/publicStudyset';
import { readCardFilter } from 'shared/utilities/studyCardFilter';
import { isHttpStatus } from 'state/api/apiClient';
import { useGetPublicStudyset } from 'state/api/studysetsAPI';
import { ownerSessionExpired } from 'state/local/owner';
import { GuestStudyContext } from './shared/GuestStudyContext';
import { StudyLoading, StudyUnavailable } from './shared/StudyLoadState';
import StudyView, { isStudyMode, MODE_TITLE_KEYS } from './StudyView';

const untilLoaded = (query: { state: { data: unknown } }) =>
    query.state.data === undefined;

const ToLogin = () => {
    const { pathname, search } = useLocation();
    return <Navigate to="/login" state={{ from: pathname + search }} replace />;
};

const GuestStudySet = ({
    studysetId,
    mode,
}: {
    studysetId: string;
    mode: StudyMode;
}) => {
    const { t } = useTranslation(['common', 'study']);
    // Only a failed load is tried again. Never fetched again mid-session: an edit would change the cards being
    // studied, and unpublishing the set would end the session.
    const { data, error } = useGetPublicStudyset(studysetId, {
        staleTime: Infinity,
        refetchOnWindowFocus: untilLoaded,
        refetchOnReconnect: untilLoaded,
    });
    const termImage = t('publicView.termImage');
    const definitionImage = t('publicView.definitionImage');
    // The study modes use the cards in effect dependencies.
    const studyset = useMemo(
        () =>
            data &&
            toStudiedSet(studysetId, data.studyset, {
                term: termImage,
                definition: definitionImage,
            }),
        [data, studysetId, termImage, definitionImage]
    );
    useBrowserTitle(
        studyset?.title
            ? `${studyset.title} | ${t(`study:modes.${MODE_TITLE_KEYS[mode]}.title`)}`
            : t('pageTitles.study')
    );

    if (studyset) {
        if (studyset.cards.length === 0) {
            return <Navigate to={`/view/${studysetId}`} replace />;
        }
        return (
            <GuestStudyContext.Provider value>
                <StudyView
                    key={`${studysetId}:${mode}`}
                    mode={mode}
                    studysetId={studysetId}
                    studyset={studyset}
                    cards={studyset.cards}
                    cardFilter="all"
                />
            </GuestStudyContext.Provider>
        );
    }
    // Private or missing: it may be the visitor's own, so ask who they are.
    if (isHttpStatus(error, 404)) return <ToLogin />;
    if (error) {
        return <StudyUnavailable reason="failed" studysetId={studysetId} />;
    }
    return <StudyLoading />;
};

/**
 * Studying while logged out: any public set, with nothing saved. What needs an
 * account goes to login and comes back, as every study link once did: Review,
 * assignments, and starred or category cards, which public sets don't show.
 */
const GuestStudyMode = () => {
    const { studysetId = '', mode } = useParams<{
        studysetId: string;
        mode: string;
    }>();
    const [searchParams] = useSearchParams();
    // Someone whose session ran out would study without their progress saved.
    // Read once: signing in from another tab mustn't end a guest's session.
    const [expired] = useState(ownerSessionExpired);

    if (!isStudyMode(mode)) {
        return <Navigate to={`/view/${studysetId}`} replace />;
    }
    if (
        expired ||
        mode === STUDY_MODES.REVIEW ||
        readAssignmentParam(searchParams) ||
        readCardFilter(searchParams).kind !== 'all'
    ) {
        return <ToLogin />;
    }
    return <GuestStudySet studysetId={studysetId} mode={mode} />;
};

export default GuestStudyMode;
