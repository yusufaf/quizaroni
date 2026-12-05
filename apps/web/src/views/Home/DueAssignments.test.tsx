// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatDue } from 'shared/utilities/assignments';
import DueAssignments from './DueAssignments';

const SET = '00000000-0000-4000-8000-00000000000a';
const DUE = '2099-03-01T17:00:00.000Z';

const mocks = vi.hoisted(() => ({
    enabled: true,
    due: { data: [] as unknown[] | undefined, isError: false },
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('state/api/teacherAPI', () => ({
    useClassesEnabled: () => mocks.enabled,
}));

vi.mock('state/api/classesAPI', () => ({
    useDueAssignments: () => mocks.due,
}));

const assignment = {
    id: 'a1',
    classId: 'c1',
    className: 'Biology',
    studysetUUID: SET,
    setTitle: 'Cells',
    title: 'Quiz 1',
    dueAt: DUE,
    createdAt: '2026-12-01T10:00:00.000Z',
    createdByViewer: false,
    completedByViewer: false,
};

const renderDue = () =>
    render(
        <MemoryRouter>
            <DueAssignments />
        </MemoryRouter>
    );

beforeEach(() => {
    mocks.enabled = true;
    mocks.due = { data: [assignment], isError: false };
});

describe('DueAssignments', () => {
    it('lists each assignment with its class, set and due date', () => {
        renderDue();
        expect(screen.getByText('classes.assignments.dueHeading')).toBeTruthy();
        expect(screen.getByText('Quiz 1')).toBeTruthy();
        expect(screen.getByText('Biology · Cells')).toBeTruthy();
        expect(
            screen.getByText(
                `classes.assignments.dueOn:${JSON.stringify({ date: formatDue(DUE) })}`
            )
        ).toBeTruthy();
        expect(
            screen
                .getByRole('link', { name: 'classes.assignments.start' })
                .getAttribute('href')
        ).toBe(`/study/${SET}/flashcards?assignment=a1`);
    });

    it('renders nothing with classrooms off', () => {
        mocks.enabled = false;
        const { container } = renderDue();
        expect(container.textContent).toBe('');
    });

    it('renders nothing while loading or when nothing is due', () => {
        mocks.due = { data: undefined, isError: false };
        const loading = renderDue();
        expect(loading.container.textContent).toBe('');
        loading.unmount();

        mocks.due = { data: [], isError: false };
        expect(renderDue().container.textContent).toBe('');
    });

    it('says when the list could not load', () => {
        mocks.due = { data: undefined, isError: true };
        renderDue();
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.assignments.dueLoadFailed'
        );
    });
});
