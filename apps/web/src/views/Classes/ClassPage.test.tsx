// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from '@testing-library/react';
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
    leave: vi.fn(),
    remove: vi.fn(),
    removePending: false,
    toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('react-toastify', () => ({ toast: mocks.toast }));

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 't1' }, isAuthenticated: true }),
}));

vi.mock('state/api/teacherAPI', () => ({
    useTeacherStatus: () => mocks.status,
}));

vi.mock('state/api/classesAPI', () => ({
    useClass: () => mocks.detail,
    useLeaveClass: () => ({ mutate: mocks.leave, isPending: false }),
    useDeleteClass: () => ({
        mutate: mocks.remove,
        isPending: mocks.removePending,
    }),
    useRenameClass: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('./ClassSets', () => ({
    default: ({ viewerRole }: { viewerRole: string }) => (
        <p>sets:{viewerRole}</p>
    ),
}));

vi.mock('./ClassStream', () => ({
    default: ({ classId }: { classId: string }) => <p>stream:{classId}</p>,
}));

vi.mock('./ClassAssignments', () => ({
    default: ({ viewerRole }: { viewerRole: string }) => (
        <p>assignments:{viewerRole}</p>
    ),
}));

vi.mock('./ClassLeaderboard', () => ({
    default: ({
        viewerRole,
        setId,
    }: {
        viewerRole: string;
        setId: string | null;
    }) => (
        <p>
            leaderboard:{viewerRole}:{setId ?? 'all'}
        </p>
    ),
}));

vi.mock('./People', () => ({
    default: ({ viewerRole }: { viewerRole: string }) => (
        <p>people:{viewerRole}</p>
    ),
}));

vi.mock('./InvitePanel', () => ({
    default: ({ cls }: { cls: { joinCode: string } }) => (
        <p>invite:{cls.joinCode}</p>
    ),
}));

vi.mock('./ClassInvites', () => ({
    default: ({ viewerRole }: { viewerRole: string }) => (
        <p>invites:{viewerRole}</p>
    ),
}));

const ON = done({ enabled: true, policy: 'admin_approved', status: 'none' });

const CLASS = { id: 'c1', name: 'Biology', memberCount: 2 };

beforeEach(() => {
    mocks.status = ON;
    mocks.detail = { isPending: true, isError: false };
    mocks.leave.mockReset();
    mocks.leave.mockImplementation(
        (_: unknown, opts: { onSuccess?: () => void }) => opts.onSuccess?.()
    );
    mocks.remove.mockReset();
    mocks.removePending = false;
    mocks.remove.mockImplementation(
        (_: unknown, opts: { onSuccess?: () => void }) => opts.onSuccess?.()
    );
    mocks.toast.success.mockClear();
    mocks.toast.error.mockClear();
});

const renderPage = (search = '') =>
    render(
        <MemoryRouter initialEntries={[`/classes/c1${search}`]}>
            <Routes>
                <Route path="/classes/:classId" element={<ClassPage />} />
                <Route path="/classes" element={<p>classes-list</p>} />
            </Routes>
        </MemoryRouter>
    );

const openManage = () =>
    fireEvent.click(
        screen.getByRole('button', { name: 'classes.manage.label' })
    );

const openDelete = () => {
    openManage();
    fireEvent.click(
        screen.getByRole('menuitem', { name: 'classes.delete.action' })
    );
    return screen.getByRole('dialog');
};

const openPeople = () =>
    fireEvent.click(screen.getByRole('tab', { name: 'classes.people.tab' }));

describe('ClassPage refetches', () => {
    const failed = (query: Query, error: unknown = new Error('offline')) => ({
        ...query,
        error,
        isError: true,
    });
    const CLS = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });

    it('keeps the page when a refetch fails', () => {
        mocks.status = failed(ON);
        mocks.detail = failed(CLS);
        renderPage();
        expect(screen.getByText('invite:ABCDEFGH')).toBeTruthy();
        expect(screen.queryByText('classes.loadFailed')).toBeNull();
    });

    it('reports a first load that fails', () => {
        mocks.detail = failed(done(undefined));
        renderPage();
        expect(screen.getByText('classes.loadFailed')).toBeTruthy();
    });

    it('is a not-found page once the class is gone', () => {
        mocks.detail = failed(CLS, new HttpError(404, 'Not Found'));
        renderPage();
        expect(screen.getByText('notFound.title')).toBeTruthy();
    });
});

describe('ClassPage leaderboard tab', () => {
    const tab = () =>
        screen.queryByRole('tab', { name: 'classes.leaderboard.tab' });
    const open = (
        role: string,
        leaderboard?: { enabled: boolean; joined: boolean },
        search = ''
    ) => {
        mocks.detail = done({ ...CLASS, role, joinCode: null, leaderboard });
        renderPage(search);
    };

    it('is hidden when the server has no leaderboards', () => {
        open('student');
        expect(tab()).toBeNull();
    });

    it('opens the leaderboard', () => {
        open('student', { enabled: true, joined: false });
        fireEvent.click(tab()!);
        expect(screen.getByText('leaderboard:student:all')).toBeTruthy();
    });

    it('opens from a link, on the linked set', () => {
        const link = '?tab=leaderboard&set=s1';
        open('student', { enabled: true, joined: false }, link);
        expect(screen.getByText('leaderboard:student:s1')).toBeTruthy();
        cleanup();
        // Without a leaderboard, the link still opens the class.
        open('student', undefined, link);
        expect(screen.getByText('sets:student')).toBeTruthy();
    });

    it('while off, stays for teachers and for students who joined', () => {
        open('student', { enabled: false, joined: false });
        expect(tab()).toBeNull();
        cleanup();
        open('student', { enabled: false, joined: true });
        expect(tab()).not.toBeNull();
        cleanup();
        open('co_teacher', { enabled: false, joined: false });
        expect(tab()).not.toBeNull();
    });
});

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
        const { unmount } = renderPage();
        expect(
            screen.getByRole('heading', { level: 1, name: 'Biology' })
        ).toBeTruthy();
        expect(screen.getByText('invite:ABCDEFGH')).toBeTruthy();
        unmount();

        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        renderPage();
        expect(screen.queryByText(/invite:/)).toBeNull();
    });

    it('shows join controls and invite links to teachers only', () => {
        mocks.detail = done({ ...CLASS, role: 'co_teacher', joinCode: 'X' });
        const { unmount } = renderPage();
        expect(screen.getByText('invites:co_teacher')).toBeTruthy();
        unmount();

        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        renderPage();
        expect(screen.queryByText(/invites:/)).toBeNull();
    });

    it('opens on the Sets tab, passing the viewer’s role', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        const { unmount } = renderPage();
        expect(
            screen
                .getByRole('tab', { name: 'classes.sets.tab' })
                .getAttribute('aria-selected')
        ).toBe('true');
        expect(screen.getByText('sets:owner')).toBeTruthy();
        expect(screen.queryByText(/people:/)).toBeNull();
        unmount();

        mocks.detail = done({ ...CLASS, role: 'co_teacher', joinCode: 'X' });
        const second = renderPage();
        expect(screen.getByText('sets:co_teacher')).toBeTruthy();
        second.unmount();

        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        renderPage();
        expect(screen.getByText('sets:student')).toBeTruthy();
    });

    it('without the stream flag there is no Stream tab', () => {
        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        renderPage();
        expect(
            screen.queryByRole('tab', { name: 'classes.stream.tab' })
        ).toBeNull();
        expect(screen.queryByText(/stream:/)).toBeNull();
    });

    it('with the stream flag, opens on the Stream tab, listed first', () => {
        mocks.status = done({ ...(ON.data as object), stream: true });
        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        renderPage();
        const tabs = screen.getAllByRole('tab');
        expect(tabs[0]!.textContent).toBe('classes.stream.tab');
        expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
        expect(screen.getByText('stream:c1')).toBeTruthy();
        expect(screen.queryByText(/sets:/)).toBeNull();
        fireEvent.click(screen.getByRole('tab', { name: 'classes.sets.tab' }));
        expect(screen.getByText('sets:student')).toBeTruthy();
        expect(screen.queryByText(/stream:/)).toBeNull();
    });

    it('the Assignments tab passes the viewer’s role', () => {
        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        renderPage();
        expect(screen.queryByText(/assignments:/)).toBeNull();
        fireEvent.click(
            screen.getByRole('tab', { name: 'classes.assignments.tab' })
        );
        expect(screen.getByText('assignments:student')).toBeTruthy();
        expect(screen.queryByText(/sets:/)).toBeNull();
    });

    it('the People tab shows the member list', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        renderPage();
        openPeople();
        expect(screen.getByText('people:owner')).toBeTruthy();
    });

    it('offers Leave to co-teachers and students, not the owner', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        const { unmount } = renderPage();
        expect(screen.queryByText('classes.leave.button')).toBeNull();
        unmount();

        for (const role of ['co_teacher', 'student']) {
            mocks.detail = done({ ...CLASS, role, joinCode: null });
            const view = renderPage();
            expect(screen.getByText('classes.leave.button')).toBeTruthy();
            view.unmount();
        }
    });

    it('leaving goes back to the class list', () => {
        mocks.detail = done({ ...CLASS, role: 'student', joinCode: null });
        renderPage();
        fireEvent.click(screen.getByText('classes.leave.button'));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('classes.leave.body')).toBeTruthy();
        fireEvent.click(within(dialog).getByText('classes.leave.action'));

        expect(mocks.leave).toHaveBeenCalledTimes(1);
        expect(screen.getByText('classes-list')).toBeTruthy();
        expect(mocks.toast.success).toHaveBeenCalledWith(
            'classes.leave.left:{"name":"Biology"}'
        );
    });

    it('warns a co-teacher that their shared sets leave with them', () => {
        mocks.detail = done({ ...CLASS, role: 'co_teacher', joinCode: null });
        renderPage();
        fireEvent.click(screen.getByText('classes.leave.button'));
        expect(
            within(screen.getByRole('dialog')).getByText(
                'classes.leave.body classes.leave.setsUnshared'
            )
        ).toBeTruthy();
    });

    it('offers Rename and Delete to the owner only', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        const { unmount } = renderPage();
        openManage();
        expect(
            screen.getByRole('menuitem', { name: 'classes.rename.action' })
        ).toBeTruthy();
        expect(
            screen.getByRole('menuitem', { name: 'classes.delete.action' })
        ).toBeTruthy();
        unmount();

        for (const role of ['co_teacher', 'student']) {
            mocks.detail = done({ ...CLASS, role, joinCode: null });
            const view = renderPage();
            expect(
                screen.queryByRole('button', { name: 'classes.manage.label' })
            ).toBeNull();
            view.unmount();
        }
    });

    it('Rename opens the rename dialog with the current name', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        renderPage();
        openManage();
        fireEvent.click(
            screen.getByRole('menuitem', { name: 'classes.rename.action' })
        );
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('classes.rename.title')).toBeTruthy();
        expect(
            (
                within(dialog).getByRole('textbox', {
                    name: /classes\.rename\.nameLabel/,
                }) as HTMLInputElement
            ).value
        ).toBe('Biology');
    });

    it('the delete dialog names the class', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        renderPage();
        const dialog = openDelete();
        expect(
            within(dialog).getByText('classes.delete.title:{"name":"Biology"}')
        ).toBeTruthy();
        expect(within(dialog).getByText('classes.delete.body')).toBeTruthy();
        expect(mocks.remove).not.toHaveBeenCalled();
    });

    it('deleting goes back to the class list', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        renderPage();
        const dialog = openDelete();
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'classes.delete.action',
            })
        );

        expect(mocks.remove).toHaveBeenCalledTimes(1);
        expect(screen.getByText('classes-list')).toBeTruthy();
        expect(mocks.toast.success).toHaveBeenCalledWith(
            'classes.delete.deleted:{"name":"Biology"}'
        );
    });

    it('the delete dialog can’t be cancelled while deleting', () => {
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        mocks.removePending = true;
        renderPage();
        const dialog = openDelete();
        const cancel = within(dialog).getByRole('button', {
            name: 'buttons.cancel',
        }) as HTMLButtonElement;
        expect(cancel.disabled).toBe(true);
        fireEvent.keyDown(dialog, { key: 'Escape' });
        expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('a failed delete shows an error', () => {
        mocks.remove.mockImplementation(
            (_: unknown, opts: { onError?: () => void }) => opts.onError?.()
        );
        mocks.detail = done({ ...CLASS, role: 'owner', joinCode: 'ABCDEFGH' });
        renderPage();
        const dialog = openDelete();
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'classes.delete.action',
            })
        );

        expect(mocks.toast.error).toHaveBeenCalledWith('classes.delete.failed');
        expect(screen.queryByText('classes-list')).toBeNull();
    });
});
