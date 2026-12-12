import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vite-plus/test';
import { BOM } from 'shared/utilities/csv';
import type { StudentProgress } from 'state/api/classesAPI';
import {
    assignmentResultsCsv,
    assignmentResultsFileName,
    csvDateTime,
} from './assignmentResultsCsv';

const t = ((k: string) => k) as unknown as TFunction<'common'>;
const K = 'classes.assignments.progress.csv.';

// Built from local times, so the expected text holds in any time zone.
const DONE = new Date(2026, 11, 1, 9, 5).toISOString();

const students: StudentProgress[] = [
    {
        userId: 'z',
        name: 'Zoë, "Z"',
        email: 'z@x.org',
        status: 'completed',
        bestAccuracy: 74.6,
        timeSpentSeconds: 3660,
        late: true,
        completedAt: DONE,
        lastActivityAt: DONE,
    },
    {
        userId: 'c',
        name: '=cmd',
        email: '',
        status: 'not_started',
        bestAccuracy: null,
        timeSpentSeconds: 20,
        late: false,
        completedAt: null,
        lastActivityAt: null,
    },
];

describe('assignmentResultsCsv', () => {
    it('writes one row per student under translated headers', () => {
        expect(assignmentResultsCsv(students, t)).toBe(
            BOM +
                [
                    `${K}student,${K}email,${K}status,${K}accuracy,${K}minutes,${K}late,${K}completedAt,${K}lastActivity`,
                    `"Zoë, ""Z""",z@x.org,classes.assignments.progress.status.completed,75,61,${K}yes,2026-12-01 09:05,2026-12-01 09:05`,
                    `'=cmd,,classes.assignments.progress.status.notStarted,,0,${K}no,,`,
                ].join('\r\n') +
                '\r\n'
        );
    });
});

describe('csvDateTime', () => {
    it('is local time to the minute, blank when missing', () => {
        expect(csvDateTime(new Date(2026, 0, 2, 3, 4, 59).toISOString())).toBe(
            '2026-01-02 03:04'
        );
        expect(csvDateTime(null)).toBe('');
    });
});

describe('assignmentResultsFileName', () => {
    const day = new Date(2026, 11, 1);

    it('replaces characters a file name cannot hold', () => {
        expect(assignmentResultsFileName('Unit 1: Cells/Atoms', day)).toBe(
            'Quizaroni_Unit 1_ Cells_Atoms_results_2026-12-01.csv'
        );
    });

    it('cuts a long title without splitting a character', () => {
        const name = assignmentResultsFileName(`${'a'.repeat(99)}😀😀`, day);
        expect(name).toBe(
            `Quizaroni_${'a'.repeat(99)}😀_results_2026-12-01.csv`
        );
    });

    it('falls back when the title is blank', () => {
        expect(assignmentResultsFileName('   ', day)).toBe(
            'Quizaroni_assignment_results_2026-12-01.csv'
        );
    });
});
