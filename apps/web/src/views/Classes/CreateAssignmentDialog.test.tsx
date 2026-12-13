// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
    ASSIGNMENT_TITLE_MAX,
    type AssignmentStudySettings,
    DEFAULT_ASSIGNMENT_SETTINGS,
} from '@quizaroni/shared-types';
import CreateAssignmentDialog from './CreateAssignmentDialog';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

const mocks = vi.hoisted(() => ({
    sets: { data: [] as unknown[], isPending: false, isError: false },
    defaults: {
        data: undefined as AssignmentStudySettings | undefined,
        isSuccess: false,
    },
    create: vi.fn(),
    onClose: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

vi.mock('state/api/classesAPI', () => ({
    useClassSets: () => mocks.sets,
    useAssignmentDefaults: () => mocks.defaults,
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
    mocks.defaults = { data: undefined, isSuccess: false };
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

describe('CreateAssignmentDialog study settings', () => {
    const INSTANCE: AssignmentStudySettings = {
        ...DEFAULT_ASSIGNMENT_SETTINGS,
        modes: ['flashcards', 'matching'],
        maxAttempts: 3,
    };
    const loadDefaults = () => {
        mocks.defaults = { data: INSTANCE, isSuccess: true };
    };
    const openSettings = () =>
        fireEvent.click(
            screen.getByRole('button', {
                name: /classes\.assignments\.settings\.section/,
            })
        );
    const maxAttempts = () =>
        screen.getByRole('textbox', {
            name: 'classes.assignments.settings.maxAttempts',
        }) as HTMLInputElement;
    const mode = (name: string) =>
        screen.getByRole('checkbox', { name }) as HTMLInputElement;
    const hideResults = () =>
        screen.getByRole('checkbox', {
            name: 'classes.assignments.settings.hideResults',
        }) as HTMLInputElement;
    const sent = () => mocks.create.mock.calls[0]![0];

    it('prefills from instance defaults', () => {
        loadDefaults();
        renderDialog();
        openSettings();
        expect(maxAttempts().value).toBe('3');
        expect(mode('modes.flashcards.title').checked).toBe(true);
        expect(mode('modes.multipleChoice.title').checked).toBe(false);
        expect(mode('modes.matching.title').checked).toBe(true);
    });

    it('sends no settings when nothing changed', async () => {
        loadDefaults();
        renderDialog();
        choose('Cells');
        fireEvent.click(submit());
        await waitFor(() => expect(mocks.create).toHaveBeenCalled());
        expect(sent()).not.toHaveProperty('settings');
    });

    it('sends only the settings the teacher changed', async () => {
        loadDefaults();
        renderDialog();
        choose('Cells');
        openSettings();
        fireEvent.click(hideResults());
        fireEvent.click(mode('modes.typeWrite.title'));
        fireEvent.click(submit());
        await waitFor(() => expect(mocks.create).toHaveBeenCalled());
        expect(sent().settings).toEqual({
            hideResults: true,
            modes: ['flashcards', 'matching', 'type-write'],
        });
    });

    it('the timer switch and its seconds send timePerCard', async () => {
        renderDialog();
        choose('Cells');
        openSettings();
        fireEvent.click(
            screen.getByRole('checkbox', {
                name: 'classes.assignments.settings.timer',
            })
        );
        fireEvent.change(
            screen.getByRole('textbox', {
                name: 'classes.assignments.settings.seconds',
            }),
            { target: { value: '45' } }
        );
        fireEvent.click(submit());
        await waitFor(() => expect(mocks.create).toHaveBeenCalled());
        expect(sent().settings).toEqual({ timePerCard: 45 });
    });

    it('submitting while defaults are still loading sends only the edited fields', async () => {
        renderDialog();
        choose('Cells');
        openSettings();
        fireEvent.click(hideResults());
        fireEvent.click(submit());
        await waitFor(() => expect(mocks.create).toHaveBeenCalled());
        expect(sent().settings).toEqual({ hideResults: true });
    });

    it("a late defaults load keeps the teacher's edits", () => {
        const { rerender } = renderDialog();
        openSettings();
        fireEvent.change(maxAttempts(), { target: { value: '5' } });
        loadDefaults();
        rerender(
            <CreateAssignmentDialog open onClose={mocks.onClose} classId="c1" />
        );
        expect(maxAttempts().value).toBe('5');
        expect(mode('modes.multipleChoice.title').checked).toBe(false);
    });

    it('reopening after Cancel still shows the instance defaults and no old edits', async () => {
        loadDefaults();
        const { rerender } = renderDialog();
        openSettings();
        fireEvent.change(maxAttempts(), { target: { value: '7' } });
        fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
        rerender(
            <CreateAssignmentDialog
                open={false}
                onClose={mocks.onClose}
                classId="c1"
            />
        );
        await waitFor(() =>
            expect(
                screen.queryByRole('button', { name: 'buttons.cancel' })
            ).toBeNull()
        );
        rerender(
            <CreateAssignmentDialog open onClose={mocks.onClose} classId="c1" />
        );
        openSettings();
        expect(maxAttempts().value).toBe('3');
    });

    it('reopening after Assign still shows the instance defaults', async () => {
        loadDefaults();
        const { rerender } = renderDialog();
        choose('Cells');
        openSettings();
        fireEvent.change(maxAttempts(), { target: { value: '7' } });
        fireEvent.click(submit());
        await waitFor(() => expect(mocks.onClose).toHaveBeenCalled());
        rerender(
            <CreateAssignmentDialog
                open={false}
                onClose={mocks.onClose}
                classId="c1"
            />
        );
        await waitFor(() =>
            expect(
                screen.queryByRole('button', { name: 'buttons.cancel' })
            ).toBeNull()
        );
        rerender(
            <CreateAssignmentDialog open onClose={mocks.onClose} classId="c1" />
        );
        openSettings();
        expect(maxAttempts().value).toBe('3');
    });

    it('shows the defaults caption until defaults load', () => {
        const { rerender } = renderDialog();
        expect(
            screen.getByText('classes.assignments.settings.defaultsPending')
        ).toBeTruthy();
        loadDefaults();
        rerender(
            <CreateAssignmentDialog open onClose={mocks.onClose} classId="c1" />
        );
        expect(
            screen.queryByText('classes.assignments.settings.defaultsPending')
        ).toBeNull();
    });

    it("can't uncheck the last mode", () => {
        mocks.defaults = {
            data: { ...DEFAULT_ASSIGNMENT_SETTINGS, modes: ['matching'] },
            isSuccess: true,
        };
        renderDialog();
        openSettings();
        expect(mode('modes.matching.title').disabled).toBe(true);
        expect(mode('modes.flashcards.title').disabled).toBe(false);
    });

    it('an out-of-range or non-numeric max attempts disables Assign and marks the field', () => {
        renderDialog();
        choose('Cells');
        openSettings();
        for (const value of ['0', '101', 'abc', '2.5']) {
            fireEvent.change(maxAttempts(), { target: { value } });
            expect((submit() as HTMLButtonElement).disabled).toBe(true);
            expect(maxAttempts().getAttribute('aria-invalid')).toBe('true');
        }
        fireEvent.change(maxAttempts(), { target: { value: '' } });
        expect((submit() as HTMLButtonElement).disabled).toBe(false);
    });

    it('says in the section header when a setting needs a fix', () => {
        renderDialog();
        choose('Cells');
        openSettings();
        const invalid = 'classes.assignments.settings.invalid';
        expect(screen.queryByText(invalid)).toBeNull();
        fireEvent.change(maxAttempts(), { target: { value: '500' } });
        expect(screen.getByText(invalid)).toBeTruthy();
    });

    it('shows the practice-not-secure-testing note', () => {
        renderDialog();
        openSettings();
        expect(
            screen.getByText('classes.assignments.settings.practiceNote')
        ).toBeTruthy();
    });
});
