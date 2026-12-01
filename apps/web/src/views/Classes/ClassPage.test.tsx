// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HttpError } from 'state/api/apiClient';
import ClassPage from './ClassPage';

type Query = {
    data?: unknown;
    error?: unknown;
    isPending: boolean;
    isError: boolean;
};

const done = (data: unknown): Query => ({
    data,
    error: null,
    isPending: false,
    isError: false,
});

const mocks = vi.hoisted(() => ({
    status: { isPending: true, isError: false } as Query,
    detail: { isPending: true, isError: false } as Query,
    members: { isPending: true, isError: false } as Query,
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('state/api/teacherAPI', () => ({
    useTeacherStatus: () => mocks.status,
}));

vi.mock('state/api/classesAPI', () => ({
    useClass: () => mocks.detail,
    useClassMembers: () => mocks.members,
}));

vi.mock('./ClassSets', () => ({
    default: ({ canManage }: { canManage: boolean }) => (
        <p>sets:{canManage ? 'manager' : 'student'}</p>
    ),
}));

vi.mock('./InvitePanel', () => ({
    default: ({ code }: { code: string }) => <p>invite:{code}</p>,
}));

const ON = done({ enabled: true, policy: 'admin_approved', status: 'none' });

const CLASS = { id: 'c1', name: 'Biology', memberCount: 2 };

const OWNER_VIEW = [
    {
        userId: 't1',
        name: 'Ms Teacher',
        role: 'owner',
        joinedAt: '2026-11-10T10:00:00.000Z',
        email: 'teacher@example.com',
    },
    {
        userId: 's1',
        name: 'Bea',
        role: 'student',
        joinedAt: '2026-11-10T11:00:00.000Z',
        email: 'bea@example.com',
    },
];

const STUDENT_VIEW = OWNER_VIEW.map(({ email: _email, ...rest }) => rest);

beforeEach(() => {
    mocks.status = ON;
    mocks.detail = { isPending: true, isError: false };
    mocks.members = { isPending: true, isError: false };
});

const renderPage = () =>
    render(
        <MemoryRouter initialEntries={['/classes/c1']}>
            <Routes>
                <Route path="/classes/:classId" element={<ClassPage />} />
            </Routes>
        </MemoryRouter>
    );

const openPeople = () =>
    fireEvent.click(screen.getByRole('tab', { name: 'classes.people.tab' }));

describe('ClassPage', () => {
    it('is a not-found page for a class the user is not in', () => {
        mocks.detail = {
            isPending: false,
            isError: true,
            error: new HttpError(404, 'Not found'),
        };
        renderPage();
        expect(screen.getByText('notFound.title')).toBeTruthy();
    });

    it('is a not-found page while classrooms are off', () => {
        mocks.status = done({ enabled: false });
        renderPage();
        expect(screen.getByText('notFound.title')).toBeTruthy();
    });

    it('shows the invite panel to the teacher only', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        mocks.members = done(OWNER_VIEW);
        const { unmount } = renderPage();
        expect(
            screen.getByRole('heading', { level: 1, name: 'Biology' })
        ).toBeTruthy();
        expect(screen.getByText('invite:ABCDEFGH')).toBeTruthy();
        unmount();

        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        mocks.members = done(STUDENT_VIEW);
        renderPage();
        expect(screen.queryByText(/invite:/)).toBeNull();
    });

    it('opens on the Sets tab, with managing only for teachers', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        mocks.members = done(OWNER_VIEW);
        const { unmount } = renderPage();
        expect(
            screen
                .getByRole('tab', { name: 'classes.sets.tab' })
                .getAttribute('aria-selected')
        ).toBe('true');
        expect(screen.getByText('sets:manager')).toBeTruthy();
        expect(screen.queryByText('Ms Teacher')).toBeNull();
        unmount();

        mocks.detail = done({ ...CLASS, role: 'co_teacher', joinCode: 'X' });
        const second = renderPage();
        expect(screen.getByText('sets:manager')).toBeTruthy();
        second.unmount();

        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        renderPage();
        expect(screen.getByText('sets:student')).toBeTruthy();
    });

    it('lists people with their roles, and emails when the server sends them', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        mocks.members = done(OWNER_VIEW);
        renderPage();
        openPeople();
        expect(
            screen.getByText('classes.peopleCount:{"count":2}')
        ).toBeTruthy();
        expect(screen.getByText('Ms Teacher')).toBeTruthy();
        expect(
            screen.getByText('classes.roles.owner · teacher@example.com')
        ).toBeTruthy();
        expect(
            screen.getByText('classes.roles.student · bea@example.com')
        ).toBeTruthy();
    });

    it('shows a student no email addresses', () => {
        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        mocks.members = done(STUDENT_VIEW);
        renderPage();
        openPeople();
        expect(screen.getByText('classes.roles.owner')).toBeTruthy();
        expect(screen.queryByText(/@/)).toBeNull();
    });
});
