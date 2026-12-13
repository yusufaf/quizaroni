// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import RenameClassDialog from './RenameClassDialog';

const mocks = vi.hoisted(() => ({
    rename: vi.fn(),
    pending: false,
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
    useRenameClass: () => ({
        mutateAsync: mocks.rename,
        isPending: mocks.pending,
    }),
}));

beforeEach(() => {
    mocks.rename.mockReset();
    mocks.pending = false;
    mocks.onClose.mockReset();
    mocks.toast.success.mockClear();
    mocks.toast.error.mockClear();
});

const renderDialog = () =>
    render(
        <RenameClassDialog
            open
            onClose={mocks.onClose}
            classId="c1"
            name="Biology"
        />
    );

const field = () =>
    screen.getByRole('textbox', {
        name: /classes\.rename\.nameLabel/,
    }) as HTMLInputElement;

const save = () =>
    screen.getByRole('button', {
        name: 'classes.rename.submit',
    }) as HTMLButtonElement;

describe('RenameClassDialog', () => {
    it('starts with the current name', () => {
        renderDialog();
        expect(field().value).toBe('Biology');
    });

    it('can’t submit a blank or unchanged name', () => {
        renderDialog();
        expect(save().disabled).toBe(true);
        fireEvent.change(field(), { target: { value: '   ' } });
        expect(save().disabled).toBe(true);
        fireEvent.change(field(), { target: { value: ' Biology ' } });
        expect(save().disabled).toBe(true);
        fireEvent.change(field(), { target: { value: 'Chemistry' } });
        expect(save().disabled).toBe(false);
    });

    it('submits the trimmed name, toasts the new name and closes', async () => {
        mocks.rename.mockResolvedValue({ id: 'c1', name: 'Chemistry' });
        renderDialog();
        fireEvent.change(field(), { target: { value: '  Chemistry ' } });
        fireEvent.click(save());
        await waitFor(() => expect(mocks.onClose).toHaveBeenCalledTimes(1));
        expect(mocks.rename).toHaveBeenCalledWith('Chemistry');
        expect(mocks.toast.success).toHaveBeenCalledWith(
            'classes.rename.renamed:{"name":"Chemistry"}'
        );
    });

    it('can’t be closed or edited while the rename is pending', () => {
        mocks.pending = true;
        renderDialog();
        // Read-only, not disabled, so the field keeps focus for a retry.
        expect(field().readOnly).toBe(true);
        expect(field().disabled).toBe(false);
        const cancel = screen.getByRole('button', {
            name: 'buttons.cancel',
        }) as HTMLButtonElement;
        expect(cancel.disabled).toBe(true);
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(mocks.onClose).not.toHaveBeenCalled();
        fireEvent.change(field(), { target: { value: 'Chemistry' } });
        fireEvent.submit(field().closest('form')!);
        expect(mocks.rename).not.toHaveBeenCalled();
    });

    it('a failed rename shows an error and stays open', async () => {
        mocks.rename.mockRejectedValue(new Error('boom'));
        renderDialog();
        fireEvent.change(field(), { target: { value: 'Chemistry' } });
        fireEvent.click(save());
        await waitFor(() =>
            expect(mocks.toast.error).toHaveBeenCalledWith(
                'classes.rename.failed'
            )
        );
        expect(mocks.onClose).not.toHaveBeenCalled();
        expect(screen.getByRole('dialog')).toBeTruthy();
    });
});
