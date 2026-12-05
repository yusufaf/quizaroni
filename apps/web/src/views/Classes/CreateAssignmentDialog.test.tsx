// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ASSIGNMENT_TITLE_MAX } from '@quizaroni/shared-types';
import CreateAssignmentDialog from './CreateAssignmentDialog';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

const mocks = vi.hoisted(() => ({
    sets: { data: [] as unknown[], isPending: false, isError: false },
    create: vi.fn(),
    onClose: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

vi.mock('state/api/classesAPI', () => ({
    useClassSets: () => mocks.sets,
    useCreateAssignment: () => ({
        mutateAsync: mocks.create,
        isPending: false,
    }),
}));

const set = (studysetUUID: string, title: string) => ({
    studysetUUID,
    title,
    description: '',
    termCount: 3,
    username: 'mrs-k',
    updatedAt: '2026-11-10T10:00:00.000Z',
    addedAt: '2026-11-10T10:00:00.000Z',
    ownedByViewer: true,
});

const renderDialog = () =>
    render(
        <CreateAssignmentDialog open onClose={mocks.onClose} classId="c1" />
    );

const choose = (title: string) => {
    fireEvent.mouseDown(
        screen.getByRole('combobox', { name: /classes\.assignments\.setLabel/ })
    );
    fireEvent.click(screen.getByRole('option', { name: title }));
};

const titleField = () =>
    screen.getByRole('textbox', {
        name: /classes\.assignments\.titleLabel/,
    }) as HTMLInputElement;

const dueField = () =>
    screen.getByLabelText(/classes\.assignments\.dueLabel/) as HTMLInputElement;

const submit = () =>
    screen.getByRole('button', { name: 'classes.assignments.create' });

beforeEach(() => {
    mocks.sets = {
        data: [set(A, 'Cells'), set(B, 'Organs')],
        isPending: false,
        isError: false,
    };
    mocks.create.mockReset().mockResolvedValue({});
    mocks.onClose.mockReset();
});

describe('CreateAssignmentDialog', () => {
    it('fills the title from the chosen set until the teacher types one', () => {
        renderDialog();
        choose('Cells');
        expect(titleField().value).toBe('Cells');
        choose('Organs');
        expect(titleField().value).toBe('Organs');
        fireEvent.change(titleField(), { target: { value: 'Week 1' } });
        choose('Cells');
        expect(titleField().value).toBe('Week 1');
    });

    it('cuts a long set title to the limit', () => {
        mocks.sets.data = [set(A, 'x'.repeat(250))];
        renderDialog();
        choose('x'.repeat(250));
        expect(titleField().value).toHaveLength(ASSIGNMENT_TITLE_MAX);
        expect((submit() as HTMLButtonElement).disabled).toBe(false);
    });

    it('submits no due date when the field is empty', async () => {
        renderDialog();
        choose('Cells');
        fireEvent.click(submit());
        await waitFor(() => expect(mocks.onClose).toHaveBeenCalled());
        expect(mocks.create).toHaveBeenCalledWith({
            studysetUUID: A,
            title: 'Cells',
            dueAt: null,
        });
    });

    it('submits the due date as an instant in the teacher’s time zone', async () => {
        renderDialog();
        choose('Cells');
        fireEvent.change(titleField(), { target: { value: '  Quiz  ' } });
        fireEvent.change(dueField(), { target: { value: '2026-12-10T17:30' } });
        fireEvent.click(submit());
        await waitFor(() => expect(mocks.create).toHaveBeenCalled());
        expect(mocks.create.mock.calls[0]![0]).toEqual({
            studysetUUID: A,
            title: 'Quiz',
            dueAt: new Date('2026-12-10T17:30').toISOString(),
        });
    });

    it('starts empty again after Cancel', async () => {
        const { rerender } = renderDialog();
        choose('Cells');
        fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
        expect(mocks.onClose).toHaveBeenCalled();
        // The parent keeps the dialog mounted while it is closed.
        rerender(
            <CreateAssignmentDialog
                open={false}
                onClose={mocks.onClose}
                classId="c1"
            />
        );
        // The form clears once the closing transition ends.
        await waitFor(() =>
            expect(
                screen.queryByRole('button', { name: 'buttons.cancel' })
            ).toBeNull()
        );
        rerender(
            <CreateAssignmentDialog open onClose={mocks.onClose} classId="c1" />
        );
        expect(titleField().value).toBe('');
    });

    it('drops a chosen set that is no longer shared', () => {
        const { rerender } = renderDialog();
        choose('Cells');
        mocks.sets = { ...mocks.sets, data: [set(B, 'Organs')] };
        rerender(
            <CreateAssignmentDialog open onClose={mocks.onClose} classId="c1" />
        );
        expect((submit() as HTMLButtonElement).disabled).toBe(true);
    });

    it('cannot submit again while closing after a create', async () => {
        const { rerender } = renderDialog();
        choose('Cells');
        fireEvent.click(submit());
        await waitFor(() => expect(mocks.onClose).toHaveBeenCalled());
        rerender(
            <CreateAssignmentDialog
                open={false}
                onClose={mocks.onClose}
                classId="c1"
            />
        );
        const stale = screen.queryByRole('button', {
            name: 'classes.assignments.create',
        });
        // Still on screen while fading out.
        expect(stale).not.toBeNull();
        fireEvent.submit(stale!.closest('form')!);
        expect(mocks.create).toHaveBeenCalledTimes(1);
    });

    it('needs a set before it can submit', () => {
        renderDialog();
        expect((submit() as HTMLButtonElement).disabled).toBe(true);
    });

    it('says to share a set first when the class has none', () => {
        mocks.sets.data = [];
        renderDialog();
        expect(screen.getByText('classes.assignments.noSets')).toBeTruthy();
        expect((submit() as HTMLButtonElement).disabled).toBe(true);
    });

    it('waits for the sets instead of saying there are none', () => {
        mocks.sets = {
            data: undefined as never,
            isPending: true,
            isError: false,
        };
        renderDialog();
        expect(screen.queryByText('classes.assignments.noSets')).toBeNull();
        expect((submit() as HTMLButtonElement).disabled).toBe(true);
    });
});
