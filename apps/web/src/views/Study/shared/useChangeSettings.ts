import { useCallback } from 'react';
import type { Card, StudyMode, StudySessionSettings } from 'shared/types';
import { useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';

// Saving settings remembers them for this mode and applies them to the
// running session without restarting it (#425). `setOrder` is the order
// Shuffle off puts the remaining cards back in.
export const useChangeSettings = (mode: StudyMode, setOrder: Card[]) =>
    useCallback(
        (settings: StudySessionSettings) => {
            useStudySettingsStore.getState().remember(mode, settings);
            useStudySessionStore.getState().updateSettings(settings, setOrder);
        },
        [mode, setOrder]
    );
