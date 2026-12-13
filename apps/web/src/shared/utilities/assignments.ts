import type {
    AssignableStudyMode,
    AssignmentStudySettings,
} from '@quizaroni/shared-types';
import { STUDY_MODES } from 'shared/constants';
import { UUIDSchema } from 'shared/schemas';
import type { StudySessionSettings } from 'shared/types';
import { dateLocale } from 'i18n/languages';

export const ASSIGNMENT_PARAM = 'assignment';

// Study started from an assignment carries its ID in the URL, so the session
// can be tagged with it (and survive a reload). Without a mode it opens the
// first one the teacher allows.
export const assignmentStudyPath = (
    a: {
        id: string;
        studysetUUID: string;
        settings?: AssignmentStudySettings;
    },
    mode: AssignableStudyMode = a.settings?.modes[0] ?? STUDY_MODES.FLASHCARDS
) =>
    `/study/${a.studysetUUID}/${mode}?${ASSIGNMENT_PARAM}=${encodeURIComponent(a.id)}`;

// The session settings a teacher forces (#280). Unset options stay the
// student's choice.
export const assignmentOverrides = (
    s: AssignmentStudySettings
): Partial<StudySessionSettings> => ({
    ...(s.shuffle ? { shuffleCards: true } : {}),
    ...(s.timePerCard !== null
        ? { timedMode: true, timePerCard: s.timePerCard }
        : {}),
});

export const attemptsLeft = (max: number | null, used: number): number | null =>
    max === null ? null : Math.max(0, max - used);

export const readAssignmentParam = (
    params: URLSearchParams
): string | undefined => {
    const parsed = UUIDSchema.safeParse(params.get(ASSIGNMENT_PARAM));
    return parsed.success ? parsed.data : undefined;
};

export const isOverdue = (dueAt: string | null, now = Date.now()): boolean =>
    dueAt !== null && Date.parse(dueAt) < now;

// Locale-neutral units, like the '<1d' interval label in flashcards.
export const formatStudyTime = (seconds: number): string => {
    if (seconds < 60) return '<1m';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

export const formatDue = (dueAt: string): string =>
    new Date(dueAt).toLocaleString(dateLocale(), {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
