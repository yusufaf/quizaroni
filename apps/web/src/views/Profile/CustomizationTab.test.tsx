// @vitest-environment jsdom
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { DEFAULT_USER_RESPONSE, TIME_FORMATS } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import CustomizationTab from './CustomizationTab';

const h = vi.hoisted(() => ({
    mutateAsync: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string) => key,
        i18n: { resolvedLanguage: 'en', changeLanguage: vi.fn() },
    }),
}));

vi.mock('state/api/usersAPI', () => ({
    useUpdateUserMetadata: () => ({ mutateAsync: h.mutateAsync }),
}));

vi.mock('react-toastify', () => ({ toast: { error: h.toastError } }));

vi.mock('./Appearance/AppearanceSection', () => ({ default: () => null }));
vi.mock('./ResetCustomizationSection', () => ({ default: () => null }));
vi.mock('views/ViewStudySet/NotificationsDialog/NotificationsDialog', () => ({
    default: () => null,
}));
vi.mock('components/NamedColorsDialog/NamedColorsDialog', () => ({
    default: () => null,
}));

const renderTab = () =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <CustomizationTab userData={DEFAULT_USER_RESPONSE.user} />
        </ThemeProvider>
    );

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('CustomizationTab saves', () => {
    it.each([
        'profile.showSecondsInTimestamps',
        'profile.confirmDestructiveActions',
        'profile.hapticFeedback',
    ])('toasts when saving %s fails', async (name) => {
        h.mutateAsync.mockRejectedValue(new Error('x'));
        renderTab();
        const toggle = screen.getByLabelText(name) as HTMLInputElement;
        fireEvent.click(toggle);
        await waitFor(() =>
            expect(h.toastError).toHaveBeenCalledWith('errors.saveFailed')
        );
        expect(toggle.disabled).toBe(false);
    });

    it('toasts when saving a select fails', async () => {
        h.mutateAsync.mockRejectedValue(new Error('x'));
        renderTab();
        fireEvent.mouseDown(screen.getByText('profile.twelveHour'));
        fireEvent.click(
            screen.getByRole('option', { name: 'profile.twentyFourHour' })
        );
        await waitFor(() =>
            expect(h.toastError).toHaveBeenCalledWith('errors.saveFailed')
        );
        expect(h.mutateAsync).toHaveBeenCalledWith({
            updates: { preferredTimeFormat: TIME_FORMATS.TWENTY_FOUR_HOUR },
        });
    });

    it('sends the change and shows no toast on success', async () => {
        h.mutateAsync.mockResolvedValue({});
        renderTab();
        const toggle = screen.getByLabelText(
            'profile.showSecondsInTimestamps'
        ) as HTMLInputElement;
        fireEvent.click(toggle);
        expect(h.mutateAsync).toHaveBeenCalledWith({
            updates: { showSeconds: true },
        });
        await waitFor(() => expect(toggle.disabled).toBe(false));
        expect(h.toastError).not.toHaveBeenCalled();
    });
});
