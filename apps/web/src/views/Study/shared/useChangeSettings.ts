import { useCallback } from 'react';
import type { Card, StudyMode, StudySessionSettings } from 'shared/types';
import { useStudySessionStore } from 'state/stores/studySession';
import {
    getRememberedSettings,
    useStudySettingsStore,
} from 'state/stores/studySettings';
import { useAssignmentSession } from './AssignmentSessionContext';

// Saving settings remembers them for this mode and applies them to the
// running session without restarting it (#425). `setOrder` is the order
// Shuffle off puts the remaining cards back in. What an assignment forces
// applies to the session but is never remembered for personal study (#280).
export const useChangeSettings = (mode: StudyMode, setOrder: Card[]) => {
    const overrides = useAssignmentSession()?.overrides;
    return useCallback(
        (settings: StudySessionSettings) => {
            const remembered = getRememberedSettings(mode);
            const toRemember = { ...settings };
            for (const key of Object.keys(overrides ?? {})) {
                (toRemember as Record<string, unknown>)[key] =
                    remembered[key as keyof StudySessionSettings];
            }
            useStudySettingsStore.getState().remember(mode, toRemember);
            useStudySessionStore
                .getState()
                .updateSettings({ ...settings, ...overrides }, setOrder);
        },
        [mode, setOrder, overrides]
    );
};
