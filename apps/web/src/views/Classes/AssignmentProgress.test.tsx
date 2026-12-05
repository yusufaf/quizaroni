// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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
};

const student = (over: Record<string, unknown>) => ({
    userId: 'u',
    name: 'Ada',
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

beforeEach(() => {
    mocks.status = done({ enabled: true });
    mocks.progress = { isPending: true, isError: false };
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

    it('says when the class has no students', () => {
        mocks.progress = done({ assignment: ASSIGNMENT, students: [] });
        renderPage();
        expect(
            screen.getByText('classes.assignments.progress.noStudents')
        ).toBeTruthy();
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
