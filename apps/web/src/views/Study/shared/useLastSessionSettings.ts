import { useEffect, useRef, type MutableRefObject } from 'react';
import type {
    StudyMode,
    StudySessionSettings,
    StudySessionState,
} from 'shared/types';
import { getRememberedSettings } from 'state/stores/studySettings';

// Holds the settings of the most recent session so the next one (Study again,
// or the restart after a session ends) starts with them. Before any session,
// it holds what the student last saved in this mode (#425).
export const useLastSessionSettings = (
    mode: StudyMode,
    session: StudySessionState | null
) => {
    const last = useRef<StudySessionSettings | null>(null);
    last.current ??= getRememberedSettings(mode);
    useEffect(() => {
        if (session) last.current = session.settings;
    }, [session?.settings]);
    // Set above on the first render, so never null from here on.
    return last as MutableRefObject<StudySessionSettings>;
};
