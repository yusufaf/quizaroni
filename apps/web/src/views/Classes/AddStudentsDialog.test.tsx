// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HttpError } from 'state/api/apiClient';
import AddStudentsDialog from './AddStudentsDialog';

const mocks = vi.hoisted(() => ({
    create: vi.fn(),
    onClose: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('react-toastify', () => ({ toast: mocks.toast }));

vi.mock('state/api/classesAPI', () => ({
    useCreateStudents: () => ({
        mutateAsync: mocks.create,
        isPending: false,
    }),
}));

beforeEach(() => {
    mocks.create.mockReset();
    mocks.onClose.mockReset();
    mocks.toast.error.mockClear();
});

const renderDialog = () =>
    render(
        <AddStudentsDialog
            classId="c1"
            className="Biology"
            open
            onClose={mocks.onClose}
        />
    );

const fileInput = () =>
    document.querySelector('input[type="file"]') as HTMLInputElement;

const upload = async (content: string | Uint8Array) => {
    const file = new File([content as BlobPart], 'roster.csv', {
        type: 'text/csv',
    });
    fireEvent.change(fileInput(), { target: { files: [file] } });
    await screen.findByRole('table');
};

// Without a header row the dialog asks about the columns before any table.
const uploadHeaderless = async (content: string) => {
    fireEvent.change(fileInput(), {
        target: { files: [new File([content], 'roster.csv')] },
    });
    await screen.findByRole('radiogroup');
};

const layoutRadio = (layout: string) =>
    screen.getByRole('radio', {
        name: new RegExp(`addStudents\\.layouts\\.${layout}`),
    }) as HTMLInputElement;

const submitButton = () =>
    screen.getByRole('button', {
        name: /classes\.people\.addStudents\.submit/,
    }) as HTMLButtonElement;

const CREATED = {
    kind: 'created',
    students: [
        { userId: 'u1', name: 'Ada', username: 'ada_l', password: 'pw-1' },
        { userId: 'u2', name: 'Bo', username: 'bo', password: 'pw-2' },
        { userId: 'u3', name: 'Cy', username: 'cy_c', password: 'pw-3' },
    ],
};

describe('AddStudentsDialog', () => {
    it('previews the rows, creates the accounts and keeps the last step open', async () => {
        mocks.create.mockResolvedValue(CREATED);
        renderDialog();
        await upload('name,username\nAda,ada_l\nBo,\nCy,cy_c\n');

        expect(screen.getAllByRole('row')).toHaveLength(4);
        expect(
            screen.getByText('classes.people.addStudents.autoUsername')
        ).toBeTruthy();
        fireEvent.click(submitButton());

        expect(
            await screen.findByText('classes.people.addStudents.onlyOnce')
        ).toBeTruthy();
        expect(mocks.create).toHaveBeenCalledWith([
            { name: 'Ada', username: 'ada_l' },
            { name: 'Bo', username: null },
            { name: 'Cy', username: 'cy_c' },
        ]);

        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(mocks.onClose).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'buttons.done' }));
        expect(mocks.onClose).toHaveBeenCalled();
    });

    it('prints the slips on every click, one per student', async () => {
        mocks.create.mockResolvedValue(CREATED);
        const print = vi.spyOn(window, 'print').mockImplementation(() => {});
        renderDialog();
        await upload('Ada\nBo\nCy\n');
        fireEvent.click(submitButton());
        const button = await screen.findByRole('button', {
            name: 'classes.people.addStudents.printSlips',
        });
        expect(document.querySelector('.qz-print-only')).toBeNull();

        fireEvent.click(button);
        await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
        const slips = screen.getAllByTestId('credential-slip');
        expect(slips).toHaveLength(3);
        expect(slips[1]!.textContent).toContain('bo');
        expect(slips[1]!.textContent).toContain('pw-2');
        expect(slips[1]!.textContent).toContain('Biology');
        expect(slips[1]!.textContent).toContain(
            `${window.location.origin}/login`
        );

        fireEvent.click(button);
        await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
        print.mockRestore();
    });

    it('reads a Windows-1252 file', async () => {
        renderDialog();
        await upload(new Uint8Array([0x4d, 0x61, 0x72, 0xed, 0x61]));
        expect(screen.getByText('María')).toBeTruthy();
    });

    it('marks a duplicate in the file and blocks submitting', async () => {
        renderDialog();
        await upload('name,username\nAda,same_one\nBo,Same_One\n');
        expect(
            screen.getByText('classes.people.addStudents.errors.duplicate')
        ).toBeTruthy();
        expect(submitButton().disabled).toBe(true);
    });

    it('shows a username the server says is taken on its row', async () => {
        mocks.create.mockResolvedValue({
            kind: 'invalid',
            errors: [{ row: 1, field: 'username', reason: 'taken' }],
        });
        renderDialog();
        await upload('name,username\nAda,ada_l\nBo,bo_b\n');
        fireEvent.click(submitButton());
        const message = await screen.findByText(
            'classes.people.addStudents.errors.taken'
        );
        expect(message.closest('tr')?.textContent).toContain('Bo');
        expect(screen.getByRole('alert').textContent).toContain(
            'classes.people.addStudents.rowErrors'
        );
    });

    it('asks what the columns are when there is no header row', async () => {
        mocks.create.mockResolvedValue(CREATED);
        renderDialog();
        await uploadHeaderless('Nguyen,Ava\nLee,Bo\n');

        expect(screen.getByRole('alert').textContent).toBe(
            'classes.people.addStudents.columnsHint'
        );
        const radios = screen.getAllByRole('radio') as HTMLInputElement[];
        expect(radios.map((radio) => radio.checked)).toEqual([
            false,
            false,
            false,
        ]);
        expect(screen.queryByRole('table')).toBeNull();
        expect(submitButton().disabled).toBe(true);
        fireEvent.click(submitButton());
        expect(mocks.create).not.toHaveBeenCalled();

        fireEvent.click(layoutRadio('name_username'));
        expect(screen.getByText('Nguyen')).toBeTruthy();
        expect(screen.getByText('Ava')).toBeTruthy();

        fireEvent.click(layoutRadio('last_first'));
        expect(screen.getByText('Ava Nguyen')).toBeTruthy();
        expect(submitButton().disabled).toBe(false);
        fireEvent.click(submitButton());
        await screen.findByText('classes.people.addStudents.onlyOnce');
        expect(mocks.create).toHaveBeenCalledWith([
            { name: 'Ava Nguyen', username: null },
            { name: 'Bo Lee', username: null },
        ]);
    });

    it('clears the server errors when the columns change', async () => {
        mocks.create.mockResolvedValue({
            kind: 'invalid',
            errors: [{ row: 0, field: 'username', reason: 'taken' }],
        });
        renderDialog();
        await uploadHeaderless('Ada,ada_l\n');
        fireEvent.click(layoutRadio('name_username'));
        fireEvent.click(submitButton());
        await screen.findByText('classes.people.addStudents.errors.taken');
        fireEvent.click(layoutRadio('first_last'));
        expect(
            screen.queryByText('classes.people.addStudents.errors.taken')
        ).toBeNull();
    });

    it('shows an example row that has both columns', async () => {
        renderDialog();
        await uploadHeaderless('Ada,"   "\nBo,bo_l\n');
        screen.getByRole('radio', {
            name: 'classes.people.addStudents.layouts.name_username:{"name":"Bo","username":"bo_l"}',
        });
    });

    it('asks about the columns when a title comes before the header', async () => {
        renderDialog();
        await uploadHeaderless('Period 3\nLast name,First name\nNguyen,Ava\n');
        expect(screen.getAllByRole('radio')).toHaveLength(3);
    });

    it('can go back and choose another file', async () => {
        renderDialog();
        await upload('Ada\n');
        fireEvent.click(
            screen.getByRole('button', {
                name: 'classes.people.addStudents.chooseAnother',
            })
        );
        expect(fileInput()).toBeTruthy();
        expect(screen.queryByRole('table')).toBeNull();
    });

    it('explains an empty file', async () => {
        renderDialog();
        fireEvent.change(fileInput(), {
            target: { files: [new File(['name\n'], 'r.csv')] },
        });
        expect(
            await screen.findByText('classes.people.addStudents.errors.empty')
        ).toBeTruthy();
    });

    it('explains a file whose name column is not known', async () => {
        renderDialog();
        fireEvent.change(fileInput(), {
            target: {
                files: [
                    new File(
                        [
                            'Student ID,Pupil name,Username\n1001,Ava Nguyen,ava_n\n',
                        ],
                        'r.csv'
                    ),
                ],
            },
        });
        expect(
            await screen.findByText('classes.people.addStudents.errors.noName')
        ).toBeTruthy();
        expect(screen.queryByRole('table')).toBeNull();
    });

    it('joins last and first name columns', async () => {
        renderDialog();
        await upload('Last name,First name,Student ID\nNguyen,Ava,1\n');
        expect(screen.getAllByRole('row')).toHaveLength(2);
        expect(screen.getByText('Ava Nguyen')).toBeTruthy();
        expect(screen.queryByRole('radiogroup')).toBeNull();
    });

    it('says when there were too many uploads', async () => {
        mocks.create.mockRejectedValue(new HttpError(429, 'slow down'));
        renderDialog();
        await upload('Ada\n');
        fireEvent.click(submitButton());
        await waitFor(() =>
            expect(mocks.toast.error).toHaveBeenCalledWith(
                'classes.people.addStudents.errors.rateLimited'
            )
        );
    });

    it('asks before the page is left with passwords on screen', async () => {
        mocks.create.mockResolvedValue(CREATED);
        const { unmount } = renderDialog();
        await upload('Ada\n');
        const before = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(before);
        expect(before.defaultPrevented).toBe(false);

        fireEvent.click(submitButton());
        await screen.findByText('classes.people.addStudents.onlyOnce');
        const during = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(during);
        expect(during.defaultPrevented).toBe(true);

        unmount();
        const after = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(after);
        expect(after.defaultPrevented).toBe(false);
    });
});
