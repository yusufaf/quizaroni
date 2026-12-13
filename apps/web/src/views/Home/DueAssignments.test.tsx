// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
    DEFAULT_ASSIGNMENT_SETTINGS,
    type AssignmentStudySettings,
} from '@quizaroni/shared-types';
import type { StudySessionState } from 'shared/types';
import { formatDue } from 'shared/utilities/assignments';
import { useStudySessionStore } from 'state/stores/studySession';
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
    settings: DEFAULT_ASSIGNMENT_SETTINGS as AssignmentStudySettings,
    attemptsByViewer: 0,
};

const limited = (maxAttempts: number, attemptsByViewer: number) => ({
    ...assignment,
    settings: { ...DEFAULT_ASSIGNMENT_SETTINGS, maxAttempts },
    attemptsByViewer,
});

const storeSession = (over: Partial<StudySessionState>) =>
    useStudySessionStore.setState({
        activeSession: {
            studysetUUID: SET,
            mode: 'matching',
            cards: [],
            currentCardIndex: 0,
            answers: [
                {
                    cardUUID: 'c1',
                    correct: true,
                    timeSpent: 1,
                    hintsUsed: 0,
                },
            ],
            score: 0,
            streak: 0,
            maxStreak: 0,
            startTime: '2026-12-01T10:00:00.000Z',
            sessionId: 's1',
            assignmentId: 'a1',
            ...over,
        } as StudySessionState,
    });

const renderDue = () =>
    render(
        <MemoryRouter>
            <DueAssignments />
        </MemoryRouter>
    );

beforeEach(() => {
    mocks.enabled = true;
    mocks.due = { data: [assignment], isError: false };
    useStudySessionStore.setState({ activeSession: null });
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
            screen.queryByText(
                /classes\.assignments\.(attemptsLeft|noAttemptsLeft)/
            )
        ).toBeNull();
    });

    it('Start opens a menu of the allowed modes', () => {
        mocks.due = {
            data: [
                {
                    ...assignment,
                    settings: {
                        ...DEFAULT_ASSIGNMENT_SETTINGS,
                        modes: ['flashcards', 'type-write'],
                    },
                },
            ],
            isError: false,
        };
        renderDue();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.assignments.start' })
        );
        const items = screen.getAllByRole('menuitem');
        expect(items.map((i) => i.getAttribute('href'))).toEqual([
            `/study/${SET}/flashcards?assignment=a1`,
            `/study/${SET}/type-write?assignment=a1`,
        ]);
    });

    it('shows the attempts left', () => {
        mocks.due = { data: [limited(3, 1)], isError: false };
        renderDue();
        expect(
            screen.getByText(
                `classes.assignments.attemptsLeft:${JSON.stringify({ count: 2 })}`
            )
        ).toBeTruthy();
    });

    it('no attempts left disables Start', () => {
        mocks.due = { data: [limited(2, 2)], isError: false };
        renderDue();
        expect(
            screen.getByText('classes.assignments.noAttemptsLeft')
        ).toBeTruthy();
        const start = screen.getByRole('button', {
            name: 'classes.assignments.start',
        }) as HTMLButtonElement;
        expect(start.disabled).toBe(true);
    });

    it("no attempts left with an answered unfinished session shows Continue to that session's mode", () => {
        mocks.due = { data: [limited(1, 1)], isError: false };
        storeSession({});
        renderDue();
        expect(
            screen
                .getByRole('link', { name: 'classes.assignments.resume' })
                .getAttribute('href')
        ).toBe(`/study/${SET}/matching?assignment=a1`);
    });

    it("a stored session for another assignment, or with no answers, doesn't enable Continue", () => {
        mocks.due = { data: [limited(1, 1)], isError: false };
        storeSession({ assignmentId: 'other' });
        const first = renderDue();
        expect(
            screen.queryByRole('link', { name: 'classes.assignments.resume' })
        ).toBeNull();
        first.unmount();

        storeSession({ answers: [] });
        renderDue();
        expect(
            screen.queryByRole('link', { name: 'classes.assignments.resume' })
        ).toBeNull();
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
