import { useEffect, useRef, type MutableRefObject } from 'react';
import type {
    StudyMode,
    StudySessionSettings,
    StudySessionState,
    UUID,
} from 'shared/types';
import { resolveStudySettings } from 'shared/utilities/studySettings';
import {
    getRememberedDirection,
    getRememberedSettings,
} from 'state/stores/studySettings';
import { useAssignmentSession } from './AssignmentSessionContext';

// Holds the settings of the most recent session so the next one (Study again,
// or the restart after a session ends) starts with them. Before any session,
// it holds what the student last saved in this mode (#425), with whatever an
// assignment forces on top (#280). `directionOf` is a set that remembers its
// own "Answer with".
export const useLastSessionSettings = (
    mode: StudyMode,
    session: StudySessionState | null,
    directionOf?: UUID
) => {
    const assignment = useAssignmentSession();
    const last = useRef<StudySessionSettings | null>(null);
    last.current ??= resolveStudySettings(
        getRememberedSettings(mode),
        directionOf === undefined
            ? undefined
            : { answerWith: getRememberedDirection(directionOf) },
        assignment?.overrides
    );
    useEffect(() => {
        if (session) last.current = session.settings;
    }, [session?.settings]);
    // Set above on the first render, so never null from here on.
    return last as MutableRefObject<StudySessionSettings>;
};
