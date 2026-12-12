import type { TFunction } from 'i18next';
import { type CsvValue, toCsv } from 'shared/utilities/csv';
import { getDateKey } from 'shared/utilities/gamification';
import type { StudentProgress } from 'state/api/classesAPI';

export const STATUS_KEYS = {
    not_started: 'classes.assignments.progress.status.notStarted',
    in_progress: 'classes.assignments.progress.status.inProgress',
    completed: 'classes.assignments.progress.status.completed',
} as const satisfies Record<StudentProgress['status'], string>;

const pad = (n: number) => String(n).padStart(2, '0');

// Characters Windows won't take in a file name, and control characters.
// eslint-disable-next-line no-control-regex
const UNSAFE_FILE_NAME = /[\\/:*?"<>|\u0000-\u001f]/g;

// Local time as 'YYYY-MM-DD HH:mm', which Excel and Google Sheets read as a
// date and time in any locale.
export function csvDateTime(iso: string | null): string {
    if (iso === null) return '';
    const date = new Date(iso);
    return `${getDateKey(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Whole numbers only, so no locale's decimal separator gets in the way.
export function assignmentResultsCsv(
    students: StudentProgress[],
    t: TFunction<'common'>
): string {
    const header: CsvValue[] = [
        t('classes.assignments.progress.csv.student'),
        t('classes.assignments.progress.csv.email'),
        t('classes.assignments.progress.csv.status'),
        t('classes.assignments.progress.csv.accuracy'),
        t('classes.assignments.progress.csv.minutes'),
        t('classes.assignments.progress.csv.late'),
        t('classes.assignments.progress.csv.completedAt'),
        t('classes.assignments.progress.csv.lastActivity'),
    ];
    const rows = students.map((s): CsvValue[] => [
        s.name,
        s.email,
        t(STATUS_KEYS[s.status]),
        s.bestAccuracy === null ? null : Math.round(s.bestAccuracy),
        Math.round(s.timeSpentSeconds / 60),
        s.late
            ? t('classes.assignments.progress.csv.yes')
            : t('classes.assignments.progress.csv.no'),
        csvDateTime(s.completedAt),
        csvDateTime(s.lastActivityAt),
    ]);
    return toCsv([header, ...rows]);
}

export function assignmentResultsFileName(
    title: string,
    now = new Date()
): string {
    // By code point, so an emoji isn't cut in half.
    const chars = Array.from(title.replace(UNSAFE_FILE_NAME, '_').trim());
    const safe = chars.slice(0, 100).join('') || 'assignment';
    return `Quizaroni_${safe}_results_${getDateKey(now)}.csv`;
}
