import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
    AnswerWith,
    StudyMode,
    StudySessionSettings,
    UUID,
} from 'shared/types';
import { resolveStudySettings } from 'shared/utilities/studySettings';

type StudySettingsStore = {
    // The settings last saved in each mode, on this device (#425).
    byMode: Partial<Record<StudyMode, Partial<StudySessionSettings>>>;
    // Type & Write in a set with two languages has a direction of its own.
    directionBySet: Record<UUID, AnswerWith>;
    remember: (mode: StudyMode, settings: StudySessionSettings) => void;
    rememberDirection: (studysetUUID: UUID, answerWith: AnswerWith) => void;
};

export const useStudySettingsStore = create<StudySettingsStore>()(
    persist(
        (set) => ({
            byMode: {},
            directionBySet: {},
            remember: (mode, settings) =>
                set((state) => ({
                    byMode: { ...state.byMode, [mode]: settings },
                })),
            rememberDirection: (studysetUUID, answerWith) =>
                set((state) => ({
                    directionBySet: {
                        ...state.directionBySet,
                        [studysetUUID]: answerWith,
                    },
                })),
        }),
        {
            name: 'study-settings',
            version: 1,
            partialize: ({ byMode, directionBySet }) => ({
                byMode,
                directionBySet,
            }),
        }
    )
);

export const getRememberedSettings = (mode: StudyMode): StudySessionSettings =>
    resolveStudySettings(useStudySettingsStore.getState().byMode[mode]);

/** Every set starts with the definition, whatever another set was left at. */
export const getRememberedDirection = (studysetUUID: UUID): AnswerWith =>
    resolveStudySettings({
        answerWith:
            useStudySettingsStore.getState().directionBySet[studysetUUID],
    }).answerWith;
