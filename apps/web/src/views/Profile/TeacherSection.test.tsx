// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { createLightTheme } from 'shared/theme/themes';
import type { TeacherStatusResponse } from 'state/api/teacherAPI';
import TeacherSection from './TeacherSection';

const mocks = vi.hoisted(() => ({
    status: undefined as TeacherStatusResponse | undefined,
    role: 'user',
    requestTeacher: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('react-toastify', () => ({ toast: mocks.toast }));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'u1', role: mocks.role } }),
}));

vi.mock('state/api/teacherAPI', () => ({
    useTeacherStatus: () => ({ data: mocks.status }),
    useRequestTeacher: () => ({
        mutateAsync: mocks.requestTeacher,
        isPending: false,
    }),
}));

beforeEach(() => {
    vi.clearAllMocks();
    mocks.status = undefined;
    mocks.role = 'user';
});

const renderSection = () =>
    render(
        <ThemeProvider theme={createLightTheme()}>
            <TeacherSection />
        </ThemeProvider>
    );

const on = (
    policy: 'admin_approved' | 'self_declared',
    status: 'none' | 'pending' | 'approved'
): TeacherStatusResponse => ({ enabled: true, policy, status });

describe('TeacherSection', () => {
    it('renders nothing while classrooms are off or loading', () => {
        const { container, rerender } = renderSection();
        expect(container.textContent).toBe('');
        mocks.status = { enabled: false };
        rerender(
            <ThemeProvider theme={createLightTheme()}>
                <TeacherSection />
            </ThemeProvider>
        );
        expect(container.textContent).toBe('');
    });

    it('offers to turn teacher features on under self_declared', async () => {
        mocks.status = on('self_declared', 'none');
        mocks.requestTeacher.mockResolvedValue({ status: 'approved' });
        renderSection();
        expect(screen.getByText('teacher.introInstant')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'teacher.turnOn' }));
        await waitFor(() =>
            expect(mocks.toast.success).toHaveBeenCalledWith('teacher.turnedOn')
        );
        expect(mocks.requestTeacher).toHaveBeenCalledTimes(1);
    });

    it('asks an admin under admin_approved', async () => {
        mocks.status = on('admin_approved', 'none');
        mocks.requestTeacher.mockResolvedValue({ status: 'pending' });
        renderSection();
        expect(screen.getByText('teacher.introAsk')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'teacher.ask' }));
        await waitFor(() =>
            expect(mocks.toast.success).toHaveBeenCalledWith(
                'teacher.requestSent'
            )
        );
    });

    it('gives an admin the direct wording under admin_approved', () => {
        mocks.status = on('admin_approved', 'none');
        mocks.role = 'admin';
        renderSection();
        expect(
            screen.getByRole('button', { name: 'teacher.turnOn' })
        ).toBeTruthy();
    });

    it('shows a pending request without a button', () => {
        mocks.status = on('admin_approved', 'pending');
        renderSection();
        expect(screen.getByText('teacher.pending')).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('says when teacher features are on', () => {
        mocks.status = on('admin_approved', 'approved');
        renderSection();
        expect(screen.getByText('teacher.approved')).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('reports a failed request', async () => {
        mocks.status = on('admin_approved', 'none');
        mocks.requestTeacher.mockRejectedValue(new Error('offline'));
        renderSection();
        fireEvent.click(screen.getByRole('button', { name: 'teacher.ask' }));
        await waitFor(() =>
            expect(mocks.toast.error).toHaveBeenCalledWith(
                'teacher.requestFailed'
            )
        );
    });
});
