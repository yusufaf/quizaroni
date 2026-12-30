import { useCallback } from 'react';
import type { Card, StudyMode, StudySessionSettings, UUID } from 'shared/types';
import { useStudySessionStore } from 'state/stores/studySession';
import {
    getRememberedSettings,
    useStudySettingsStore,
} from 'state/stores/studySettings';
import { useAssignmentSession } from './AssignmentSessionContext';
import { useGuestStudy } from './GuestStudyContext';

// Saving settings remembers them for this mode and applies them to the
// running session without restarting it (#425). `setOrder` is the order
// Shuffle off puts the remaining cards back in. What an assignment forces
// applies to the session but is never remembered for personal study (#280).
// A guest's settings last for the session only. `directionOf` is a set that
// remembers its own "Answer with".
export const useChangeSettings = (
    mode: StudyMode,
    setOrder: Card[],
    directionOf?: UUID
) => {
    const overrides = useAssignmentSession()?.overrides;
    const guest = useGuestStudy();
    return useCallback(
        (settings: StudySessionSettings) => {
            if (!guest) {
                const remembered = getRememberedSettings(mode);
                const toRemember = { ...settings };
                for (const key of Object.keys(overrides ?? {})) {
                    (toRemember as Record<string, unknown>)[key] =
                        remembered[key as keyof StudySessionSettings];
                }
                const store = useStudySettingsStore.getState();
                if (directionOf) {
                    toRemember.answerWith = remembered.answerWith;
                    store.rememberDirection(directionOf, settings.answerWith);
                }
                store.remember(mode, toRemember);
            }
            useStudySessionStore
                .getState()
                .updateSettings({ ...settings, ...overrides }, setOrder);
        },
        [mode, setOrder, overrides, guest, directionOf]
    );
};
