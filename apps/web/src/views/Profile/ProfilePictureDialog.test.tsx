// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import {
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { createLightTheme } from 'shared/theme/themes';
import { DEFAULT_USER_DATA } from 'shared/constants';
import * as avatarUtils from 'utilities/avatarUtils';
import ProfilePictureDialog from './ProfilePictureDialog';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('react-toastify', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));

const saveMetadata = vi.hoisted(() => vi.fn());
vi.mock('state/api/usersAPI', () => ({
    useUpdateUserMetadata: () => ({
        mutateAsync: saveMetadata,
        isPending: false,
    }),
    useUploadProfilePicture: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const renderDialog = () =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <ProfilePictureDialog
                open
                onClose={vi.fn()}
                userData={{ ...DEFAULT_USER_DATA, userUUID: 'user-1' }}
            />
        </ThemeProvider>
    );

describe('ProfilePictureDialog', () => {
    it('offers the upload', () => {
        renderDialog();
        expect(
            screen.getByText('profilePictureDialog.presetAvatars')
        ).toBeTruthy();
        expect(
            screen.getByText('profilePictureDialog.uploadCustomImage')
        ).toBeTruthy();
        expect(
            screen.getByRole('button', {
                name: 'profilePictureDialog.chooseFile',
            })
        ).toBeTruthy();
    });

    it('offers the presets as one radio group and marks the choice with a check', () => {
        renderDialog();
        const group = screen.getByRole('radiogroup', {
            name: 'profilePictureDialog.presetAvatars',
        });
        const radios = within(group).getAllByRole<HTMLInputElement>('radio');
        expect(radios[0]!.name).not.toBe('');
        expect(new Set(radios.map((radio) => radio.name)).size).toBe(1);
        expect(radios.some((radio) => radio.checked)).toBe(false);

        fireEvent.click(radios[1]!);

        expect(radios.filter((radio) => radio.checked)).toEqual([radios[1]]);
        const checks = within(group).getAllByTestId('CheckIcon');
        expect(checks).toHaveLength(1);
        expect(radios[1]!.closest('label')!.contains(checks[0]!)).toBe(true);
    });

    it('saves which preset was picked along with the picture', async () => {
        renderDialog();
        fireEvent.click(screen.getByRole('radio', { name: 'Lorelei 4' }));
        fireEvent.click(screen.getByRole('button', { name: 'common:buttons.save' }));
        await waitFor(() => expect(saveMetadata).toHaveBeenCalled());
        expect(saveMetadata).toHaveBeenCalledWith({
            updates: {
                avatar: {
                    type: 'dicebear',
                    value: expect.stringMatching(/^data:image\/svg/),
                    preset: 'lorelei-3',
                },
            },
        });
    });

    it('generates avatar URLs once, not on every render', () => {
        const generateSpy = vi.spyOn(avatarUtils, 'generateDiceBearUrl');
        try {
            renderDialog();
            // 5 styles x 8 seeds = 40 preset avatars.
            expect(generateSpy.mock.calls.length).toBe(40);

            // Selecting a preset re-renders the dialog; no avatar
            // URLs should be regenerated.
            fireEvent.click(
                screen.getByRole('radio', { name: 'Adventurer 1' })
            );
            expect(generateSpy.mock.calls.length).toBe(40);
        } finally {
            generateSpy.mockRestore();
        }
    });
});
