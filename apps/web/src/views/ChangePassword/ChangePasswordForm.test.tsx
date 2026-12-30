// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthRequestError } from 'shared/auth/session/sessionClient';
import ChangePasswordForm from './ChangePasswordForm';

vi.mock('state/api/brandingAPI', () => ({
    useBranding: () => ({ name: null, logo: null }),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

const changePassword = vi.fn();
const signOut = vi.fn();
let mustChangePassword = true;

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({
        user: {
            id: 'u1',
            email: 'u1@student.quizaroni.invalid',
            name: 'Sam',
            role: 'user',
            mustChangePassword,
        },
        changePassword,
        signOut,
    }),
}));

const Where = () => <p>at:{useLocation().pathname}</p>;

const renderAt = (from?: string) =>
    render(
        <MemoryRouter
            initialEntries={[
                { pathname: '/change-password', state: from && { from } },
            ]}
        >
            <Routes>
                <Route
                    path="/change-password"
                    element={<ChangePasswordForm />}
                />
                <Route path="*" element={<Where />} />
            </Routes>
        </MemoryRouter>
    );

const fill = (password: string, confirm = password) => {
    fireEvent.change(screen.getByLabelText(/changePassword\.current/), {
        target: { value: 'temp-pass-1' },
    });
    fireEvent.change(screen.getByLabelText(/changePassword\.new/), {
        target: { value: password },
    });
    fireEvent.change(screen.getByLabelText(/fields\.confirmPassword/), {
        target: { value: confirm },
    });
    fireEvent.click(
        screen.getByRole('button', { name: 'changePassword.submit' })
    );
};

beforeEach(() => {
    changePassword.mockReset();
    signOut.mockReset();
    mustChangePassword = true;
});

describe('ChangePasswordForm', () => {
    it('explains why only when a change is required', () => {
        const { unmount } = renderAt();
        expect(screen.getByText('changePassword.intro')).toBeTruthy();
        unmount();
        mustChangePassword = false;
        renderAt();
        expect(screen.queryByText('changePassword.intro')).toBeNull();
    });

    it('changes the password and returns where the user was going', async () => {
        changePassword.mockResolvedValue(undefined);
        renderAt('/classes/c1');
        fill('new-pass-123');
        expect(await screen.findByText('at:/classes/c1')).toBeTruthy();
        expect(changePassword).toHaveBeenCalledWith({
            currentPassword: 'temp-pass-1',
            newPassword: 'new-pass-123',
        });
    });

    it('goes home when there is nowhere to return to', async () => {
        changePassword.mockResolvedValue(undefined);
        renderAt('https://evil.example/');
        fill('new-pass-123');
        expect(await screen.findByText('at:/')).toBeTruthy();
    });

    it('catches a mismatch without a request', async () => {
        renderAt();
        fill('new-pass-123', 'other-pass-123');
        expect(await screen.findByText('errors.passwordMismatch')).toBeTruthy();
        expect(changePassword).not.toHaveBeenCalled();
    });

    it.each([
        ['PASSWORD_UNCHANGED', 'changePassword.unchanged'],
        ['INVALID_PASSWORD', 'changePassword.wrongCurrent'],
    ])('explains %s', async (code, message) => {
        changePassword.mockRejectedValue(new AuthRequestError(400, 'no', code));
        renderAt();
        fill('new-pass-123');
        expect((await screen.findByRole('alert')).textContent).toBe(message);
    });

    it('can sign out instead', () => {
        signOut.mockResolvedValue(undefined);
        renderAt();
        fireEvent.click(
            screen.getByRole('button', { name: 'changePassword.signOut' })
        );
        expect(signOut).toHaveBeenCalled();
    });
});
