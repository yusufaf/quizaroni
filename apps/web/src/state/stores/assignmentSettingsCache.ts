import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AssignmentStudySettings } from '@quizaroni/shared-types';

export type StudyAssignmentEntry = {
    settings: AssignmentStudySettings;
    attemptsByViewer: number;
    attemptSessionIds: string[];
};

type CachedEntry = StudyAssignmentEntry & { savedAt: number };

export const ASSIGNMENT_SETTINGS_CACHE_MAX = 100;

type AssignmentSettingsCacheStore = {
    // Keyed by account and assignment, so one student's attempts never stand
    // in for another's on a shared device.
    byKey: Record<string, CachedEntry>;
    get: (userId: string, assignmentId: string) => StudyAssignmentEntry | null;
    save: (
        userId: string,
        assignmentId: string,
        entry: StudyAssignmentEntry
    ) => void;
    remove: (userId: string, assignmentId: string) => void;
};

const keyOf = (userId: string, assignmentId: string) =>
    `${userId}:${assignmentId}`;

// The last settings fetched for an assignment, so study opens offline with
// the teacher's settings rather than none (#280).
export const useAssignmentSettingsCache =
    create<AssignmentSettingsCacheStore>()(
        persist(
            (set, get) => ({
                byKey: {},
                get: (userId, assignmentId) => {
                    const cached = get().byKey[keyOf(userId, assignmentId)];
                    if (!cached) return null;
                    const { savedAt: _savedAt, ...entry } = cached;
                    return entry;
                },
                save: (userId, assignmentId, entry) =>
                    set((state) => {
                        const byKey: Record<string, CachedEntry> = {
                            ...state.byKey,
                            [keyOf(userId, assignmentId)]: {
                                ...entry,
                                savedAt: Date.now(),
                            },
                        };
                        const keys = Object.keys(byKey);
                        if (keys.length > ASSIGNMENT_SETTINGS_CACHE_MAX) {
                            keys.sort(
                                (a, b) => byKey[b]!.savedAt - byKey[a]!.savedAt
                            )
                                .slice(ASSIGNMENT_SETTINGS_CACHE_MAX)
                                .forEach((key) => delete byKey[key]);
                        }
                        return { byKey };
                    }),
                remove: (userId, assignmentId) =>
                    set((state) => {
                        const key = keyOf(userId, assignmentId);
                        if (!(key in state.byKey)) return state;
                        const { [key]: _removed, ...byKey } = state.byKey;
                        return { byKey };
                    }),
            }),
            {
                name: 'assignment-settings',
                version: 1,
                partialize: (state) => ({ byKey: state.byKey }),
            }
        )
    );
