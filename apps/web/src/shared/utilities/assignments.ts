import { STUDY_MODES } from 'shared/constants';
import { UUIDSchema } from 'shared/schemas';
import { dateLocale } from 'i18n/languages';

export const ASSIGNMENT_PARAM = 'assignment';

// Study started from an assignment carries its ID in the URL, so the session
// can be tagged with it (and survive a reload).
export const assignmentStudyPath = (a: { id: string; studysetUUID: string }) =>
    `/study/${a.studysetUUID}/${STUDY_MODES.FLASHCARDS}?${ASSIGNMENT_PARAM}=${encodeURIComponent(a.id)}`;

export const readAssignmentParam = (
    params: URLSearchParams
): string | undefined => {
    const parsed = UUIDSchema.safeParse(params.get(ASSIGNMENT_PARAM));
    return parsed.success ? parsed.data : undefined;
};

export const isOverdue = (dueAt: string | null, now = Date.now()): boolean =>
    dueAt !== null && Date.parse(dueAt) < now;

export const formatDue = (dueAt: string): string =>
    new Date(dueAt).toLocaleString(dateLocale(), {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
