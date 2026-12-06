import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { StudyMode, StudySessionSettings } from 'shared/types';
import { resolveStudySettings } from 'shared/utilities/studySettings';

type StudySettingsStore = {
    // The settings last saved in each mode, on this device (#425).
    byMode: Partial<Record<StudyMode, Partial<StudySessionSettings>>>;
    remember: (mode: StudyMode, settings: StudySessionSettings) => void;
};

export const useStudySettingsStore = create<StudySettingsStore>()(
    persist(
        (set) => ({
            byMode: {},
            remember: (mode, settings) =>
                set((state) => ({
                    byMode: { ...state.byMode, [mode]: settings },
                })),
        }),
        {
            name: 'study-settings',
            version: 1,
            partialize: (state) => ({ byMode: state.byMode }),
        }
    )
);

export const getRememberedSettings = (mode: StudyMode): StudySessionSettings =>
    resolveStudySettings(useStudySettingsStore.getState().byMode[mode]);
