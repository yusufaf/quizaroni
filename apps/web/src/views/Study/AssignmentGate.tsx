import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { DEFAULT_ASSIGNMENT_SETTINGS } from '@quizaroni/shared-types';
import type { Card, StudyMode } from 'shared/types';
import {
    assignmentOverrides,
    assignmentStudyPath,
    attemptsLeft,
} from 'shared/utilities/assignments';
import { useStudyAssignment } from 'state/api/classesAPI';
import { usePendingAnswerSessionIds } from 'state/local/hooks/usePendingAnswerSessionIds';
import {
    isSessionFor,
    reconcileSessionCards,
    useStudySessionStore,
} from 'state/stores/studySession';
import {
    type AssignmentSession,
    AssignmentSessionContext,
} from './shared/AssignmentSessionContext';
import { StudyLoading, StudyUnavailable } from './shared/StudyLoadState';

type Props = {
    assignmentId: string;
    studysetId: string;
    mode: StudyMode;
    // The set's cards and the cards a new session would hold, to predict
    // whether the stored session resumes or restarts.
    setCards: Card[];
    sessionCards: Card[];
    children: ReactNode;
};

// Applies an assignment's study settings (#280): a disallowed mode redirects
// to an allowed one, and with no attempts left a new session can't start.
// Practice, not a secure test: the server enforces only the attempt limit.
const AssignmentGate = ({
    assignmentId,
    studysetId,
    mode,
    setCards,
    sessionCards,
    children,
}: Props) => {
    const study = useStudyAssignment(assignmentId);
    const pending = usePendingAnswerSessionIds(assignmentId);
    // Decide only on this mount's reads, never an earlier visit's cache. A
    // disabled query (signed out) never fetches.
    const studyReady =
        study.isFetchedAfterMount ||
        (study.isPending && study.fetchStatus === 'idle');
    const ready = studyReady && pending.isFetchedAfterMount;

    const settings = study.data?.settings ?? DEFAULT_ASSIGNMENT_SETTINGS;
    const serverIds = study.data?.attemptSessionIds;
    const pendingIds = pending.data;

    // A session becomes an attempt with its first answer, finished or not.
    const answeredId = useStudySessionStore((s) => {
        const active = s.activeSession;
        return active?.assignmentId === assignmentId &&
            active.answers.length > 0
            ? (active.sessionId ?? null)
            : null;
    });
    const [startedHere, setStartedHere] = useState<ReadonlySet<string>>(
        () => new Set()
    );
    useEffect(() => {
        if (answeredId && !startedHere.has(answeredId)) {
            setStartedHere((prev) => new Set(prev).add(answeredId));
        }
    }, [answeredId]);

    // A set of ids, never a sum: a session can be both uploaded and still
    // queued, or move from this mount to the server after a refetch.
    const used = useMemo(() => {
        const ids = new Set([
            ...(serverIds ?? []),
            ...(pendingIds ?? []),
            ...startedHere,
        ]);
        if (answeredId) ids.add(answeredId);
        return ids.size;
    }, [serverIds, pendingIds, startedHere, answeredId]);
    const left = attemptsLeft(settings.maxAttempts, used);

    const session = useMemo<AssignmentSession>(
        () => ({
            assignmentId,
            settings,
            overrides: assignmentOverrides(settings),
            attemptsLeft: left,
        }),
        [assignmentId, settings, left]
    );

    // Checked once, when ready: within a mount the last attempt's results
    // must stay on screen, and StudyResults ends that attempt instead. A
    // stored session that already has answers is an attempt already, so
    // resuming it is allowed, unless it no longer matches the set and the
    // view would start a new one.
    const blocked = useRef<boolean | null>(null);
    if (ready && blocked.current === null) {
        const stored = useStudySessionStore.getState().activeSession;
        const resumable =
            isSessionFor(stored, studysetId, mode, assignmentId, 'all') &&
            stored.answers.length > 0 &&
            reconcileSessionCards(stored, setCards, sessionCards) !== null;
        blocked.current = left === 0 && !resumable;
    }

    if (!ready) return <StudyLoading />;
    if (!(settings.modes as readonly string[]).includes(mode)) {
        return (
            <Navigate
                replace
                to={assignmentStudyPath({
                    id: assignmentId,
                    studysetUUID: studysetId,
                    settings,
                })}
            />
        );
    }
    if (blocked.current) {
        return <StudyUnavailable reason="noAttempts" studysetId={studysetId} />;
    }
    return (
        <AssignmentSessionContext.Provider value={session}>
            {children}
        </AssignmentSessionContext.Provider>
    );
};

export default AssignmentGate;
