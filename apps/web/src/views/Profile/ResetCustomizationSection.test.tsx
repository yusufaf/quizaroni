// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
    CUSTOMIZATION_DEFAULTS,
    INITIAL_CONFIRM_DIALOG_PROPS,
} from 'shared/constants';
import { RESET_THEME_PREFS } from 'shared/theme/prefs';
import { useGlobalStore } from 'state/stores/global';
import ResetCustomizationSection from './ResetCustomizationSection';

const h = vi.hoisted(() => ({
    mutateAsync: vi.fn(),
    isPending: false,
    options: vi.fn(),
    setThemePrefs: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('state/api/usersAPI', () => ({
    useUpdateUserMetadata: (options: unknown) => {
        h.options(options);
        return { mutateAsync: h.mutateAsync, isPending: h.isPending };
    },
}));
vi.mock('shared/theme/useTheme', () => ({
    useTheme: () => ({ setThemePrefs: h.setThemePrefs }),
}));
vi.mock('react-toastify', () => ({
    toast: { success: h.toastSuccess, error: h.toastError },
}));

const dialog = () => useGlobalStore.getState().confirmDialogProps;
const button = () =>
    screen.getByRole<HTMLButtonElement>('button', {
        name: 'resetCustomization.button',
    });
const confirm = () => act(async () => dialog().onConfirm?.());

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    h.isPending = false;
    useGlobalStore.setState({
        confirmDialogProps: { ...INITIAL_CONFIRM_DIALOG_PROPS },
    });
});

describe('ResetCustomizationSection', () => {
    it('asks first and sends nothing until confirmed', () => {
        render(<ResetCustomizationSection />);
        fireEvent.click(button());

        expect(dialog()).toMatchObject({
            open: true,
            destructive: true,
            title: 'resetCustomization.dialogTitle',
            dialogMessage: 'resetCustomization.dialogMessage',
            confirmButtonText: 'resetCustomization.confirm',
        });
        expect(h.mutateAsync).not.toHaveBeenCalled();
        expect(h.setThemePrefs).not.toHaveBeenCalled();
    });

    it('saves every setting in one request, then applies the themes', async () => {
        let finishSave = () => {};
        h.mutateAsync.mockReturnValue(
            new Promise<void>((resolve) => {
                finishSave = resolve;
            })
        );
        render(<ResetCustomizationSection />);
        fireEvent.click(button());
        await confirm();

        expect(h.mutateAsync).toHaveBeenCalledTimes(1);
        expect(h.mutateAsync).toHaveBeenCalledWith({
            updates: { ...CUSTOMIZATION_DEFAULTS, ...RESET_THEME_PREFS },
        });
        expect(h.setThemePrefs).not.toHaveBeenCalled();
        expect(h.toastSuccess).not.toHaveBeenCalled();

        await act(async () => finishSave());
        expect(h.setThemePrefs).toHaveBeenCalledWith(RESET_THEME_PREFS);
        expect(h.toastSuccess).toHaveBeenCalledWith(
            'resetCustomization.success'
        );
    });

    it('changes nothing and says so when the save fails', async () => {
        h.mutateAsync.mockRejectedValue(new Error('x'));
        render(<ResetCustomizationSection />);
        fireEvent.click(button());
        await confirm();

        expect(h.toastError).toHaveBeenCalledWith('common:errors.saveFailed');
        expect(h.setThemePrefs).not.toHaveBeenCalled();
        expect(h.toastSuccess).not.toHaveBeenCalled();
    });

    it('fails at once when offline instead of waiting', () => {
        render(<ResetCustomizationSection />);
        expect(h.options).toHaveBeenCalledWith({ networkMode: 'always' });
    });

    // The dialog hands focus back to the button, which a disabled one can't take.
    it('ignores clicks during a save without being disabled', () => {
        h.isPending = true;
        render(<ResetCustomizationSection />);
        expect(button().disabled).toBe(false);
        fireEvent.click(button());
        expect(dialog().open).toBe(false);
    });
});
