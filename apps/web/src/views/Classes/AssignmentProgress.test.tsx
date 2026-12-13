// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DEFAULT_ASSIGNMENT_SETTINGS } from '@quizaroni/shared-types';
import { HttpError } from 'state/api/apiClient';
import AssignmentProgress from './AssignmentProgress';

type Query = {
    data?: unknown;
    error?: unknown;
    isPending: boolean;
    isError: boolean;
};

const done = (data: unknown): Query => ({
    data,
    error: null,
    isPending: false,
    isError: false,
});

const failed = (error: unknown): Query => ({
    data: undefined,
    error,
    isPending: false,
    isError: true,
});

const mocks = vi.hoisted(() => ({
    status: { isPending: true, isError: false } as Query,
    progress: { isPending: true, isError: false } as Query,
    downloadFile: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('state/api/teacherAPI', () => ({
    useTeacherStatus: () => mocks.status,
}));

vi.mock('state/api/classesAPI', () => ({
    useAssignmentProgress: () => mocks.progress,
}));

vi.mock('shared/utilities/general', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    downloadFile: mocks.downloadFile,
}));

vi.mock('views/NotFound/NotFound', () => ({
    default: () => <p>not-found</p>,
}));

const ASSIGNMENT = {
    id: 'a1',
    classId: 'c1',
    className: 'Biology',
    studysetUUID: '11111111-1111-4111-8111-111111111111',
    setTitle: 'Cells',
    title: 'Quiz 1',
    dueAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    createdByViewer: true,
    completedByViewer: false,
    settings: DEFAULT_ASSIGNMENT_SETTINGS,
    attemptsByViewer: 0,
};

const student = (over: Record<string, unknown>) => ({
    userId: 'u',
    name: 'Ada',
    email: 'ada@example.com',
    status: 'not_started',
    bestAccuracy: null,
    timeSpentSeconds: 0,
    late: false,
    completedAt: null,
    lastActivityAt: null,
    ...over,
});

const renderPage = () =>
    render(
        <MemoryRouter initialEntries={['/classes/c1/assignments/a1']}>
            <Routes>
                <Route
                    path="/classes/:classId/assignments/:assignmentId"
                    element={<AssignmentProgress />}
                />
            </Routes>
        </MemoryRouter>
    );

const cells = (name: string) =>
    within(screen.getByRole('row', { name: new RegExp(`^${name}`) }))
        .getAllByRole('cell')
        .map((c) => c.textContent);

const missed = (over: Record<string, unknown>) => ({
    cardUUID: 'c',
    prompt: 'Mitosis',
    deleted: false,
    missedBy: 1,
    misses: 1,
    answers: 1,
    ...over,
});

beforeEach(() => {
    mocks.status = done({ enabled: true });
    mocks.progress = { isPending: true, isError: false };
    mocks.downloadFile.mockClear();
});

describe('AssignmentProgress', () => {
    it("shows each student's status, best accuracy, time and late flag", () => {
        mocks.progress = done({
            assignment: ASSIGNMENT,
            students: [
                student({
                    userId: 's1',
                    name: 'Ada',
                    status: 'completed',
                    bestAccuracy: 74.6,
                    timeSpentSeconds: 3660,
                }),
                student({
                    userId: 's2',
                    name: 'Bo',
                    status: 'in_progress',
                    timeSpentSeconds: 30,
                    late: true,
                }),
            ],
            missedCards: [],
        });
        renderPage();

        expect(
            screen.getByRole('table', {
                name: 'classes.assignments.progress.tableLabel',
            })
        ).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Quiz 1' })).toBeTruthy();
        expect(cells('Ada')).toEqual([
            'classes.assignments.progress.status.completed',
            '75%',
            '1h 1m',
            '',
        ]);
        expect(cells('Bo')).toEqual([
            'classes.assignments.progress.status.inProgress',
            '—',
            '<1m',
            'classes.assignments.progress.late',
        ]);
        expect(
            screen
                .getByRole('link', {
                    name: 'classes.assignments.progress.back',
                })
                .getAttribute('href')
        ).toBe('/classes/c1');
    });

    it('shows the settings summary', () => {
        mocks.progress = done({
            assignment: {
                ...ASSIGNMENT,
                settings: {
                    ...DEFAULT_ASSIGNMENT_SETTINGS,
                    modes: ['matching'],
                    maxAttempts: 2,
                    timePerCard: 20,
                    hideResults: true,
                    targetAccuracy: 80,
                },
            },
            students: [],
            missedCards: [],
        });
        renderPage();
        for (const label of [
            'modes.matching.title',
            'classes.assignments.settings.summary.attempts:{"count":2}',
            'classes.assignments.settings.summary.timer:{"seconds":20}',
            'classes.assignments.settings.summary.hidden',
            'classes.assignments.settings.summary.target:{"target":80}',
        ]) {
            expect(screen.getByText(label)).toBeTruthy();
        }
    });

    it('an unrestricted assignment shows only its due chip', () => {
        mocks.progress = done({
            assignment: ASSIGNMENT,
            students: [],
            missedCards: [],
        });
        renderPage();
        expect(
            screen.queryByText(/classes\.assignments\.settings\.summary/)
        ).toBeNull();
    });

    it('marks students who met the target without changing their status', () => {
        mocks.progress = done({
            assignment: {
                ...ASSIGNMENT,
                settings: {
                    ...DEFAULT_ASSIGNMENT_SETTINGS,
                    targetAccuracy: 80,
                },
            },
            students: [
                student({
                    userId: 's1',
                    name: 'Ada',
                    status: 'in_progress',
                    bestAccuracy: 79.5,
                }),
                student({
                    userId: 's2',
                    name: 'Bo',
                    status: 'completed',
                    bestAccuracy: 79.4,
                }),
                student({ userId: 's3', name: 'Cy', bestAccuracy: null }),
            ],
            missedCards: [],
        });
        renderPage();
        expect(cells('Ada').slice(0, 2)).toEqual([
            'classes.assignments.progress.status.inProgress',
            '80%classes.assignments.settings.metTarget',
        ]);
        expect(cells('Bo').slice(0, 2)).toEqual([
            'classes.assignments.progress.status.completed',
            '79%',
        ]);
        expect(cells('Cy')[1]).toBe('—');
    });

    it('says when the class has no students', () => {
        mocks.progress = done({
            assignment: ASSIGNMENT,
            students: [],
            missedCards: [],
        });
        renderPage();
        expect(
            screen.getByText('classes.assignments.progress.noStudents')
        ).toBeTruthy();
        expect(
            screen
                .getByRole('button', {
                    name: 'classes.assignments.progress.exportCsv',
                })
                .hasAttribute('disabled')
        ).toBe(true);
        expect(
            screen.queryByText('classes.assignments.progress.missed.title')
        ).toBeNull();
    });

    it('lists the most-missed cards in server order', () => {
        mocks.progress = done({
            assignment: ASSIGNMENT,
            students: [student({ userId: 's1' })],
            missedCards: [
                missed({
                    cardUUID: 'c1',
                    prompt: 'Mitosis',
                    missedBy: 2,
                    misses: 2,
                    answers: 4,
                }),
                missed({
                    cardUUID: 'c2',
                    prompt: 'Old card',
                    deleted: true,
                    misses: 1,
                    answers: 3,
                }),
                missed({ cardUUID: 'c3', prompt: '' }),
            ],
        });
        renderPage();

        const table = screen.getByRole('table', {
            name: 'classes.assignments.progress.missed.tableLabel',
        });
        const rows = within(table).getAllByRole('row').slice(1);
        expect(
            rows.map((r) =>
                within(r)
                    .getAllByRole('cell')
                    .map((c) => c.textContent)
            )
        ).toEqual([
            ['2', '50%'],
            ['1', '33%'],
            ['1', '100%'],
        ]);
        expect(rows.map((r) => r.querySelector('th')?.textContent)).toEqual([
            'Mitosis',
            'Old cardclasses.assignments.progress.missed.deleted',
            'classes.assignments.progress.missed.noText',
        ]);
        expect(
            within(table).getAllByText(
                'classes.assignments.progress.missed.deleted'
            )
        ).toHaveLength(1);
    });

    it('says when no card has been missed yet', () => {
        mocks.progress = done({
            assignment: ASSIGNMENT,
            students: [student({ userId: 's1' })],
            missedCards: [],
        });
        renderPage();
        expect(
            screen.getByText('classes.assignments.progress.missed.empty')
        ).toBeTruthy();
    });

    it('exports the results as a CSV file', () => {
        mocks.progress = done({
            assignment: ASSIGNMENT,
            students: [student({ userId: 's1', name: 'Ada' })],
            missedCards: [],
        });
        renderPage();
        fireEvent.click(
            screen.getByRole('button', {
                name: 'classes.assignments.progress.exportCsv',
            })
        );

        expect(mocks.downloadFile).toHaveBeenCalledTimes(1);
        const [content, fileName, mimeType] = mocks.downloadFile.mock
            .calls[0] as [string, string, string];
        expect(content.startsWith('\uFEFF')).toBe(true);
        expect(content).toContain('Ada');
        expect(fileName).toMatch(/^Quizaroni_Quiz 1_results_.*\.csv$/);
        expect(mimeType).toBe('text/csv;charset=utf-8');
    });

    it('is not found for students, outsiders and unknown assignments', () => {
        for (const status of [403, 404]) {
            mocks.progress = failed(new HttpError(status, 'nope'));
            const { unmount } = renderPage();
            expect(screen.getByText('not-found')).toBeTruthy();
            unmount();
        }
    });

    it('is not found with classes off', () => {
        mocks.status = done({ enabled: false });
        mocks.progress = { isPending: true, isError: false };
        renderPage();
        expect(screen.getByText('not-found')).toBeTruthy();
    });

    it('reports other failures', () => {
        mocks.progress = failed(new HttpError(500, 'boom'));
        renderPage();
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.assignments.progress.loadFailed'
        );
    });
});
