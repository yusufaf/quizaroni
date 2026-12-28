// @vitest-environment jsdom
import { expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import {
    DEFAULT_NOTIFICATION_PREFERENCES,
    DEFAULT_USER_RESPONSE,
} from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import NotificationsDialog from './NotificationsDialog';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({
        data: {
            user: {
                ...DEFAULT_USER_RESPONSE.user,
                metadata: {
                    ...DEFAULT_USER_RESPONSE.user.metadata,
                    notifications: {
                        ...DEFAULT_NOTIFICATION_PREFERENCES,
                        enabled: true,
                    },
                },
            },
        },
    }),
    useUpdateNotificationPreferences: () => ({ mutate }),
}));

const renderDialog = () =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <NotificationsDialog open onClose={vi.fn()} />
        </ThemeProvider>
    );

const mode = (name: string) =>
    within(
        screen.getByRole('radiogroup', {
            name: 'dialogs.notifications.modes.title',
        })
    ).getByRole<HTMLInputElement>('radio', {
        name: `dialogs.notifications.modes.${name}`,
    });

const lastUpdates = () => mutate.mock.lastCall![0].updates;

it('offers the modes as one radio group and marks the choice with a check', () => {
    renderDialog();
    expect(mode('regular').checked).toBe(true);
    expect(mode('regular').name).not.toBe('');
    expect(mode('calm').name).toBe(mode('regular').name);

    fireEvent.click(mode('calm'));

    expect(mode('regular').checked).toBe(false);
    expect(mode('calm').checked).toBe(true);
    expect(
        within(mode('calm').closest('label')!).getByTestId('CheckIcon')
    ).toBeTruthy();
    expect(lastUpdates()).toMatchObject({ mode: 'calm' });
});

it('brings back the custom email choices after passing through a preset', () => {
    renderDialog();
    const row = screen.getByText('dialogs.notifications.email.streakAlerts')
        .parentElement!.parentElement!;
    fireEvent.click(within(row).getByRole('checkbox'));
    expect(mode('custom').checked).toBe(true);
    const customEmail = lastUpdates().email;
    expect(customEmail.streakAlerts).toBe(false);

    fireEvent.click(mode('power-user'));
    expect(lastUpdates().email.streakAlerts).toBe(true);
    fireEvent.click(mode('custom'));

    expect(lastUpdates()).toEqual({ mode: 'custom', email: customEmail });
});
