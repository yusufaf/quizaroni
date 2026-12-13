// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ClassRole } from '@quizaroni/shared-types';
import { HttpError } from 'state/api/apiClient';
import People from './People';

const mocks = vi.hoisted(() => ({
    members: [] as unknown[],
    remove: vi.fn(),
    setRole: vi.fn(),
    transfer: vi.fn(),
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
    useClassMembers: () => ({
        data: mocks.members,
        isPending: false,
        isError: false,
    }),
    useRemoveMember: () => ({ mutate: mocks.remove, isPending: false }),
    useSetMemberRole: () => ({ mutate: mocks.setRole, isPending: false }),
    useTransferClass: () => ({ mutate: mocks.transfer, isPending: false }),
    useCreateStudents: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const member = (
    userId: string,
    name: string,
    role: ClassRole,
    email?: string
) => ({
    userId,
    name,
    role,
    joinedAt: '2026-11-10T10:00:00.000Z',
    ...(email && { email }),
});

const OWNER_VIEW = [
    member('t1', 'Ms Teacher', 'owner', 'teacher@example.com'),
    member('c1', 'Mr Co', 'co_teacher', 'co@example.com'),
    member('s1', 'Bea', 'student', 'bea@example.com'),
];

const STUDENT_VIEW = OWNER_VIEW.map(({ email: _email, ...rest }) => rest);

beforeEach(() => {
    mocks.members = OWNER_VIEW;
    for (const fn of [mocks.remove, mocks.setRole, mocks.transfer]) {
        fn.mockReset();
    }
    mocks.toast.error.mockClear();
});

const renderPeople = (viewerRole: ClassRole, viewerId: string) =>
    render(
        <People
            classId="c"
            className="Biology"
            viewerRole={viewerRole}
            viewerId={viewerId}
        />
    );

const menuFor = (name: string) =>
    screen.queryByRole('button', {
        name: `classes.people.actionsLabel:${JSON.stringify({ name })}`,
    });

const openMenu = (name: string) => {
    fireEvent.click(menuFor(name)!);
    return screen.getAllByRole('menuitem').map((item) => item.textContent);
};

describe('People', () => {
    it('lists people with their roles, and emails when the server sends them', () => {
        renderPeople('owner', 't1');
        expect(
            screen.getByText('classes.peopleCount:{"count":3}')
        ).toBeTruthy();
        expect(screen.getByText('Ms Teacher')).toBeTruthy();
        expect(
            screen.getByText('classes.roles.owner · teacher@example.com')
        ).toBeTruthy();
        expect(
            screen.getByText('classes.roles.student · bea@example.com')
        ).toBeTruthy();
    });

    it('shows a student no email addresses and no menus', () => {
        mocks.members = STUDENT_VIEW;
        renderPeople('student', 's1');
        expect(screen.getByText('classes.roles.owner')).toBeTruthy();
        expect(screen.queryByText(/@/)).toBeNull();
        for (const name of ['Ms Teacher', 'Mr Co', 'Bea']) {
            expect(menuFor(name)).toBeNull();
        }
    });

    it('shows the username of an account without an email', () => {
        mocks.members = [
            ...OWNER_VIEW,
            { ...member('s2', 'Cy', 'student'), username: 'cy_c' },
        ];
        renderPeople('owner', 't1');
        expect(screen.getByText('classes.roles.student · @cy_c')).toBeTruthy();
    });

    it('lets teachers, not students, add students from a CSV', () => {
        const button = () =>
            screen.queryByRole('button', {
                name: 'classes.people.addStudents.button',
            });
        const { unmount } = renderPeople('co_teacher', 'c1');
        fireEvent.click(button()!);
        expect(screen.getByRole('dialog')).toBeTruthy();
        unmount();
        mocks.members = STUDENT_VIEW;
        renderPeople('student', 's1');
        expect(button()).toBeNull();
    });

    it('gives the owner a menu on every other member', () => {
        renderPeople('owner', 't1');
        expect(menuFor('Ms Teacher')).toBeNull();
        expect(openMenu('Bea')).toEqual([
            'classes.people.makeCoTeacher',
            'classes.people.remove',
        ]);
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
        expect(openMenu('Mr Co')).toEqual([
            'classes.people.makeStudent',
            'classes.people.makeOwner',
            'classes.people.remove',
        ]);
    });

    it('lets a co-teacher remove students only', () => {
        renderPeople('co_teacher', 'c1');
        expect(menuFor('Ms Teacher')).toBeNull();
        expect(menuFor('Mr Co')).toBeNull();
        expect(openMenu('Bea')).toEqual(['classes.people.remove']);
    });

    it('removes a member after confirming', () => {
        renderPeople('owner', 't1');
        openMenu('Bea');
        fireEvent.click(
            screen.getByRole('menuitem', { name: 'classes.people.remove' })
        );
        const dialog = screen.getByRole('dialog');
        expect(mocks.remove).not.toHaveBeenCalled();
        fireEvent.click(
            within(dialog).getByText('classes.people.confirm.remove.action')
        );
        expect(mocks.remove).toHaveBeenCalledWith('s1', expect.anything());
    });

    it('warns that a co-teacher’s shared sets leave with them', () => {
        renderPeople('owner', 't1');
        openMenu('Mr Co');
        fireEvent.click(
            screen.getByRole('menuitem', { name: 'classes.people.makeStudent' })
        );
        expect(
            within(screen.getByRole('dialog')).getByText(
                'classes.people.confirm.demote.body classes.people.setsUnshared'
            )
        ).toBeTruthy();
        fireEvent.click(
            screen.getByText('classes.people.confirm.demote.action')
        );
        expect(mocks.setRole).toHaveBeenCalledWith(
            { userId: 'c1', role: 'student' },
            expect.anything()
        );
    });

    it('transfers the class to a co-teacher', () => {
        renderPeople('owner', 't1');
        openMenu('Mr Co');
        fireEvent.click(
            screen.getByRole('menuitem', { name: 'classes.people.makeOwner' })
        );
        fireEvent.click(
            screen.getByText('classes.people.confirm.transfer.action')
        );
        expect(mocks.transfer).toHaveBeenCalledWith('c1', expect.anything());
    });

    it('explains a refused promotion', () => {
        mocks.setRole.mockImplementation(
            (_: unknown, opts: { onError: (e: unknown) => void }) =>
                opts.onError(new HttpError(409, 'not a teacher'))
        );
        renderPeople('owner', 't1');
        openMenu('Bea');
        fireEvent.click(
            screen.getByRole('menuitem', {
                name: 'classes.people.makeCoTeacher',
            })
        );
        fireEvent.click(
            screen.getByText('classes.people.confirm.promote.action')
        );
        expect(mocks.toast.error).toHaveBeenCalledWith(
            'classes.people.notTeacher'
        );
    });
});
