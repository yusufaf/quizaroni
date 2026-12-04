// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { HttpError } from 'state/api/apiClient';
import type { ClassInvite } from 'state/api/classesAPI';
import ClassInvites from './ClassInvites';

const mocks = vi.hoisted(() => ({
    invites: [] as unknown[],
    create: vi.fn(),
    revoke: vi.fn(),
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
    useClassInvites: () => ({
        data: mocks.invites,
        isPending: false,
        isError: false,
    }),
    useCreateClassInvite: () => ({
        mutateAsync: mocks.create,
        isPending: false,
    }),
    useRevokeClassInvite: () => ({ mutate: mocks.revoke, isPending: false }),
}));

const TOKEN = 'A'.repeat(43);

const invite = (o: Partial<ClassInvite> = {}): ClassInvite => ({
    id: 'i1',
    role: 'student',
    uses: 2,
    maxUses: null,
    status: 'active',
    createdAt: '2026-12-01T10:00:00.000Z',
    expiresAt: null,
    ...o,
});

beforeEach(() => {
    mocks.invites = [];
    mocks.create.mockReset();
    mocks.revoke.mockReset();
    mocks.toast.success.mockClear();
    mocks.toast.error.mockClear();
});

const renderAs = (viewerRole: 'owner' | 'co_teacher' = 'owner') =>
    render(<ClassInvites classId="c1" viewerRole={viewerRole} />);

const openRoleSelect = () =>
    fireEvent.mouseDown(
        screen.getByRole('combobox', { name: 'classes.invites.role' })
    );

describe('ClassInvites', () => {
    it('lists invites with role, uses, expiry and status', () => {
        mocks.invites = [
            invite(),
            invite({
                id: 'i2',
                role: 'co_teacher',
                uses: 1,
                maxUses: 1,
                status: 'used_up',
                expiresAt: '2026-12-08T10:00:00.000Z',
            }),
        ];
        renderAs();
        const rows = screen.getAllByRole('row').slice(1);
        expect(rows).toHaveLength(2);
        expect(rows[0]!.textContent).toContain('classes.roles.student');
        expect(rows[0]!.textContent).toContain('classes.invite.never');
        expect(rows[0]!.textContent).toContain(
            'classes.invites.statuses.active'
        );
        expect(rows[1]!.textContent).toContain('1/1');
        expect(rows[1]!.textContent).toContain(
            new Date('2026-12-08T10:00:00.000Z').toLocaleString()
        );
        expect(rows[1]!.textContent).toContain(
            'classes.invites.statuses.used_up'
        );
    });

    it('creates a student invite and shows its link once', async () => {
        mocks.create.mockResolvedValue({ invite: invite(), token: TOKEN });
        renderAs();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invites.create' })
        );
        await waitFor(() =>
            expect(
                (
                    screen.getByLabelText(
                        'classes.invites.linkLabel'
                    ) as HTMLInputElement
                ).value
            ).toBe(`${window.location.origin}/join/invite/${TOKEN}`)
        );
        expect(mocks.create).toHaveBeenCalledWith({
            role: 'student',
            expiresInDays: 7,
            maxUses: null,
        });
        expect(screen.getByText('classes.invites.shownOnce')).toBeTruthy();
    });

    it('offers the co-teacher role only to the owner', () => {
        const { unmount } = renderAs('owner');
        openRoleSelect();
        expect(
            screen.getByRole('option', { name: 'classes.roles.co_teacher' })
        ).toBeTruthy();
        unmount();

        renderAs('co_teacher');
        openRoleSelect();
        expect(
            screen.queryByRole('option', { name: 'classes.roles.co_teacher' })
        ).toBeNull();
    });

    it('defaults a co-teacher invite to one use', async () => {
        mocks.create.mockResolvedValue({ invite: invite(), token: TOKEN });
        renderAs('owner');
        openRoleSelect();
        fireEvent.click(
            screen.getByRole('option', { name: 'classes.roles.co_teacher' })
        );
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invites.create' })
        );
        await waitFor(() =>
            expect(mocks.create).toHaveBeenCalledWith({
                role: 'co_teacher',
                expiresInDays: 7,
                maxUses: 1,
            })
        );
    });

    it('hides revoke for co-teacher invites from a co-teacher', () => {
        mocks.invites = [invite(), invite({ id: 'i2', role: 'co_teacher' })];
        renderAs('co_teacher');
        const rows = screen.getAllByRole('row').slice(1);
        expect(
            within(rows[0]!).getByRole('button', {
                name: /classes\.invites\.revokeFor/,
            })
        ).toBeTruthy();
        expect(within(rows[1]!).queryByRole('button')).toBeNull();
    });

    it('revokes after confirming', () => {
        mocks.invites = [invite()];
        renderAs();
        fireEvent.click(
            screen.getByRole('button', { name: /classes\.invites\.revokeFor/ })
        );
        fireEvent.click(
            within(screen.getByRole('dialog')).getByRole('button', {
                name: 'classes.invites.revoke',
            })
        );
        expect(mocks.revoke).toHaveBeenCalledWith('i1', expect.anything());
    });

    it('says when there are too many invites', async () => {
        mocks.create.mockRejectedValue(new HttpError(409, 'Too many'));
        renderAs();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invites.create' })
        );
        await waitFor(() =>
            expect(mocks.toast.error).toHaveBeenCalledWith(
                'classes.invites.tooMany'
            )
        );
        expect(screen.queryByLabelText('classes.invites.linkLabel')).toBeNull();
    });
});
