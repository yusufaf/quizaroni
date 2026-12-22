// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import {
    type ClassRole,
    DEFAULT_ASSIGNMENT_SETTINGS,
} from '@quizaroni/shared-types';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'react-toastify';
import GlobalConfirmDialog from 'shared/components/GlobalConfirmDialog/GlobalConfirmDialog';
import { INITIAL_CONFIRM_DIALOG_PROPS } from 'shared/constants';
import { useGlobalStore } from 'state/stores/global';
import ClassAssignments from './ClassAssignments';

const SET = '00000000-0000-4000-8000-00000000000a';

const mocks = vi.hoisted(() => ({
    assignments: [] as unknown[],
    remove: vi.fn(),
    removing: undefined as string | undefined,
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('react-toastify', () => ({
    toast: {
        error: vi.fn(),
        success: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

// GlobalConfirmDialog sets up its study set mutations when it mounts.
vi.mock('state/api/studysetsAPI', () => {
    const mutation = () => ({
        mutate: vi.fn(),
        isPending: false,
        isSuccess: false,
        isError: false,
    });
    return {
        assignedStudysetsIn: vi.fn(),
        useDeleteStudyset: mutation,
        useDuplicateStudyset: mutation,
        useBatchDeleteStudysets: mutation,
        useBatchDuplicateStudysets: mutation,
    };
});

vi.mock('state/api/classesAPI', () => ({
    useClassAssignments: () => ({
        data: mocks.assignments,
        isPending: false,
        isError: false,
    }),
    useDeleteAssignment: () => ({
        mutate: mocks.remove,
        isPending: mocks.removing !== undefined,
        variables: mocks.removing,
    }),
}));

vi.mock('./CreateAssignmentDialog', () => ({
    default: ({ open }: { open: boolean }) =>
        open ? <p>create-dialog</p> : null,
}));

const assignment = (over: Record<string, unknown> = {}) => ({
    id: 'a1',
    classId: 'c1',
    className: 'Biology',
    studysetUUID: SET,
    setTitle: 'Cells',
    title: 'Quiz 1',
    dueAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    createdByViewer: false,
    completedByViewer: false,
    settings: DEFAULT_ASSIGNMENT_SETTINGS,
    attemptsByViewer: 0,
    visibleToStudents: true,
    ...over,
});

const renderAs = (viewerRole: ClassRole) =>
    render(
        <MemoryRouter>
            <ClassAssignments classId="c1" viewerRole={viewerRole} />
            <GlobalConfirmDialog />
        </MemoryRouter>
    );

const deleteButtons = () =>
    screen.queryAllByRole('button', { name: /classes\.assignments\.delete/ });

const confirmDelete = () =>
    fireEvent.click(
        screen.getByRole('button', {
            name: 'classes.assignments.deleteConfirm.action',
        })
    );

const dialogOpen = () => useGlobalStore.getState().confirmDialogProps.open;

beforeEach(() => {
    mocks.assignments = [];
    mocks.remove.mockReset();
    mocks.removing = undefined;
    vi.mocked(toast.error).mockReset();
    useGlobalStore.setState({
        confirmDialogProps: { ...INITIAL_CONFIRM_DIALOG_PROPS },
    });
});

describe('ClassAssignments', () => {
    it("marks an assignment students can't see, which stays deletable", () => {
        mocks.assignments = [assignment({ visibleToStudents: false })];
        renderAs('owner');
        expect(
            screen.getByText('classes.assignments.notVisible')
        ).toBeTruthy();
        expect(deleteButtons()).toHaveLength(1);
    });

    it('leaves the mark off an ordinary assignment', () => {
        mocks.assignments = [assignment()];
        renderAs('owner');
        expect(screen.queryByText('classes.assignments.notVisible')).toBeNull();
    });

    it('a student starts an assignment in a mode from a menu, tagged with its ID', () => {
        mocks.assignments = [assignment()];
        renderAs('student');
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.assignments.start' })
        );
        expect(
            screen
                .getByRole('menuitem', { name: 'modes.flashcards.title' })
                .getAttribute('href')
        ).toBe(`/study/${SET}/flashcards?assignment=a1`);
        expect(
            screen.queryByRole('button', { name: 'classes.assignments.new' })
        ).toBeNull();
        expect(deleteButtons()).toHaveLength(0);
    });

    it('with one allowed mode, Start links straight to it', () => {
        mocks.assignments = [
            assignment({
                settings: {
                    ...DEFAULT_ASSIGNMENT_SETTINGS,
                    modes: ['matching'],
                },
            }),
        ];
        renderAs('student');
        expect(
            screen
                .getByRole('link', { name: 'classes.assignments.start' })
                .getAttribute('href')
        ).toBe(`/study/${SET}/matching?assignment=a1`);
    });

    it('shows the set title, without the class name', () => {
        mocks.assignments = [assignment()];
        renderAs('student');
        expect(screen.getByText('Cells')).toBeTruthy();
        expect(screen.queryByText(/Biology/)).toBeNull();
        expect(screen.getByText('classes.assignments.noDueDate')).toBeTruthy();
    });

    it('the owner creates and deletes any assignment, and has no Start', () => {
        mocks.assignments = [
            assignment(),
            assignment({ id: 'a2', title: 'Quiz 2' }),
        ];
        renderAs('owner');
        expect(
            screen.queryByRole('link', { name: 'classes.assignments.start' })
        ).toBeNull();
        expect(deleteButtons()).toHaveLength(2);
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.assignments.new' })
        );
        expect(screen.getByText('create-dialog')).toBeTruthy();
        fireEvent.click(deleteButtons()[1]!);
        confirmDelete();
        expect(mocks.remove.mock.calls[0]![0]).toBe('a2');
    });

    it("asks before deleting, and says students' results go too", () => {
        mocks.assignments = [
            assignment(),
            assignment({ id: 'a2', title: 'Quiz 2' }),
        ];
        renderAs('owner');
        fireEvent.click(deleteButtons()[1]!);
        expect(mocks.remove).not.toHaveBeenCalled();
        expect(
            screen.getByText(
                'classes.assignments.deleteConfirm.title:{"title":"Quiz 2"}'
            )
        ).toBeTruthy();
        expect(
            screen.getByText('classes.assignments.deleteConfirm.body')
        ).toBeTruthy();

        confirmDelete();
        expect(mocks.remove).toHaveBeenCalledTimes(1);
        expect(mocks.remove.mock.calls[0]![0]).toBe('a2');
        expect(dialogOpen()).toBe(false);
    });

    it('canceling keeps the assignment', () => {
        mocks.assignments = [assignment()];
        renderAs('owner');
        fireEvent.click(deleteButtons()[0]!);
        expect(dialogOpen()).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
        expect(mocks.remove).not.toHaveBeenCalled();
        expect(dialogOpen()).toBe(false);
    });

    // Confirmed from another page, a failed delete would show no error.
    it('closes the question when the page is left or shows another class', () => {
        mocks.assignments = [assignment()];
        const page = (classId?: string) => (
            <MemoryRouter>
                {classId && (
                    <ClassAssignments classId={classId} viewerRole="owner" />
                )}
                <GlobalConfirmDialog />
            </MemoryRouter>
        );
        const { rerender } = render(page('c1'));
        fireEvent.click(deleteButtons()[0]!);
        expect(dialogOpen()).toBe(true);
        rerender(page('c2'));
        expect(dialogOpen()).toBe(false);

        // The closing dialog still hides the page from role queries.
        fireEvent.click(
            screen.getByLabelText('classes.assignments.delete:{"title":"Quiz 1"}')
        );
        expect(dialogOpen()).toBe(true);
        rerender(page());
        expect(dialogOpen()).toBe(false);
        expect(mocks.remove).not.toHaveBeenCalled();
    });

    it('reports a failed delete', () => {
        mocks.assignments = [assignment()];
        renderAs('owner');
        fireEvent.click(deleteButtons()[0]!);
        confirmDelete();
        mocks.remove.mock.calls[0]![1].onError();
        expect(toast.error).toHaveBeenCalledWith(
            'classes.assignments.deleteFailed'
        );
    });

    it('a co-teacher deletes only their own assignments', () => {
        mocks.assignments = [
            assignment({ createdByViewer: true, title: 'Mine' }),
            assignment({ id: 'a2', title: 'Owner’s' }),
        ];
        renderAs('co_teacher');
        expect(
            deleteButtons().map((b) => b.getAttribute('aria-label'))
        ).toEqual(['classes.assignments.delete:{"title":"Mine"}']);
    });

    it('marks an assignment past its due date as overdue', () => {
        mocks.assignments = [
            assignment({ dueAt: '2020-01-01T00:00:00.000Z' }),
            assignment({ id: 'a2', dueAt: '2099-01-01T00:00:00.000Z' }),
        ];
        renderAs('student');
        expect(screen.getAllByText('classes.assignments.overdue')).toHaveLength(
            1
        );
    });

    // One mutation tracks one request, so every row waits while any delete
    // is in flight rather than letting a row be deleted twice.
    it('disables deleting while a delete is in flight', () => {
        mocks.assignments = [
            assignment(),
            assignment({ id: 'a2', title: 'Quiz 2' }),
        ];
        mocks.removing = 'a2';
        renderAs('owner');
        expect(
            deleteButtons().map((b) => (b as HTMLButtonElement).disabled)
        ).toEqual([true, true]);
    });

    it('a completed assignment shows Completed instead of Overdue', () => {
        mocks.assignments = [
            assignment({
                dueAt: '2020-01-01T00:00:00.000Z',
                completedByViewer: true,
            }),
            assignment({ id: 'a2', dueAt: '2020-01-01T00:00:00.000Z' }),
        ];
        renderAs('student');
        expect(
            screen.getAllByText('classes.assignments.completed')
        ).toHaveLength(1);
        expect(screen.getAllByText('classes.assignments.overdue')).toHaveLength(
            1
        );
    });

    it("managers link to each assignment's progress", () => {
        mocks.assignments = [assignment()];
        renderAs('co_teacher');
        expect(
            screen
                .getByRole('link', { name: 'classes.assignments.viewProgress' })
                .getAttribute('href')
        ).toBe('/classes/c1/assignments/a1');
    });

    it('students get no progress link', () => {
        mocks.assignments = [assignment()];
        renderAs('student');
        expect(
            screen.queryByRole('link', {
                name: 'classes.assignments.viewProgress',
            })
        ).toBeNull();
    });

    it('says when there are none', () => {
        renderAs('student');
        expect(screen.getByText('classes.assignments.empty')).toBeTruthy();
    });
});
