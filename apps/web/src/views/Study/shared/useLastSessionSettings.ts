import { useEffect, useRef } from 'react';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import type { StudySessionSettings, StudySessionState } from 'shared/types';

// Holds the settings of the most recent session so the next one (Study again,
// or the restart after a session ends) starts with them instead of defaults.
export const useLastSessionSettings = (session: StudySessionState | null) => {
    const last = useRef<StudySessionSettings>(DEFAULT_STUDY_SETTINGS);
    useEffect(() => {
        if (session) last.current = session.settings;
    }, [session?.settings]);
    return last;
};
