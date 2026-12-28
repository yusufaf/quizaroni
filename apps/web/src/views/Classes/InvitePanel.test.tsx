// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import {
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { toast } from 'react-toastify';
import type { ClassDetail } from 'state/api/classesAPI';
import InvitePanel from './InvitePanel';

const mocks = vi.hoisted(() => ({
    settings: vi.fn(),
    regenerate: vi.fn(),
    regenerating: false,
    invites: [] as { role: string; status: string }[],
    refetchInvites: vi.fn(),
}));

vi.mock('state/api/classesAPI', () => ({
    useClass: () => ({ refetch: vi.fn() }),
    useJoinSettings: () => ({ mutate: mocks.settings, isPending: false }),
    useRegenerateJoinCode: () => ({
        mutate: mocks.regenerate,
        isPending: mocks.regenerating,
    }),
    useClassInvites: () => ({
        data: mocks.invites,
        refetch: mocks.refetchInvites,
    }),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
        i18n: { resolvedLanguage: 'en' },
    }),
}));

vi.mock('react-toastify', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

const JOIN_URL = `${window.location.origin}/join/ABCDEFGH`;

const stubClipboard = (writeText?: (text: string) => Promise<void>) =>
    vi.stubGlobal('navigator', {
        ...navigator,
        clipboard: writeText ? { writeText } : undefined,
    });

const CLS: ClassDetail = {
    id: 'c1',
    name: 'Biology',
    role: 'owner',
    memberCount: 2,
    joinCode: 'ABCDEFGH',
    joinCodeEnabled: true,
    joinCodeExpiresAt: null,
};

beforeEach(() => {
    mocks.settings.mockReset();
    mocks.regenerate.mockReset();
    mocks.regenerating = false;
    mocks.invites = [];
    mocks.refetchInvites.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
});

afterEach(() => {
    vi.unstubAllGlobals();
    window.getSelection()?.removeAllRanges();
});

const renderPanel = (cls: Partial<ClassDetail> = {}) =>
    render(<InvitePanel cls={{ ...CLS, ...cls }} />);

let inviteSeq = 0;
const invite = (role: 'student' | 'co_teacher', status = 'active') => ({
    id: `i${++inviteSeq}`,
    role,
    status,
    uses: 0,
    maxUses: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    expiresAt: null,
});

const openNewCodeDialog = () => {
    fireEvent.click(
        screen.getByRole('button', { name: 'classes.invite.newCode' })
    );
    return screen.getByRole('dialog');
};

const confirmNewCode = (dialog: HTMLElement) =>
    fireEvent.click(
        within(dialog).getByRole('button', { name: 'classes.invite.newCode' })
    );

describe('InvitePanel', () => {
    it('shows the code large, the link and a labelled QR code', () => {
        renderPanel();
        expect(screen.getByText('ABCD-EFGH')).toBeTruthy();
        expect(
            (
                screen.getByLabelText(
                    'classes.invite.linkLabel'
                ) as HTMLInputElement
            ).value
        ).toBe(JOIN_URL);
        expect(
            screen.getByRole('img', {
                name: 'classes.invite.qrAlt:{"name":"Biology"}',
            })
        ).toBeTruthy();
        expect(screen.getByText('classes.invite.qrCaption')).toBeTruthy();
    });

    it('copies the code and the link', async () => {
        const writeText = vi.fn(async () => {});
        stubClipboard(writeText);
        renderPanel();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invite.copyCodeLabel' })
        );
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'classes.invite.codeCopied',
                expect.anything()
            )
        );
        expect(writeText).toHaveBeenLastCalledWith('ABCD-EFGH');
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invite.copyLink' })
        );
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'classes.invite.linkCopied',
                expect.anything()
            )
        );
        expect(writeText).toHaveBeenLastCalledWith(JOIN_URL);
    });

    it('selects the code for copying by hand without a clipboard', async () => {
        stubClipboard();
        renderPanel();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invite.copyCodeLabel' })
        );
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'classes.invite.copyCodeManually',
                expect.anything()
            )
        );
        const codeEl = screen.getByText('ABCD-EFGH');
        const selection = window.getSelection();
        expect(
            selection?.toString() === 'ABCD-EFGH' ||
                selection?.containsNode(codeEl, true)
        ).toBe(true);
    });

    it('selects the link for copying by hand without a clipboard', async () => {
        stubClipboard();
        renderPanel();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invite.copyLink' })
        );
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'classes.invite.copyLinkManually',
                expect.anything()
            )
        );
        expect(document.activeElement).toBe(
            screen.getByLabelText('classes.invite.linkLabel')
        );
    });

    it('opens the large view, and gives focus back when it closes', async () => {
        renderPanel();
        const open = screen.getByRole('button', {
            name: 'classes.invite.large.open',
        });
        open.focus();
        fireEvent.click(open);
        const dialog = screen.getByRole('dialog', {
            name: 'classes.join.title:{"name":"Biology"}',
        });
        // MUI focuses the container around the dialog.
        expect(dialog.parentElement).toBe(document.activeElement);
        fireEvent.keyDown(dialog, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(document.activeElement).toBe(open);
    });

    it('regenerates the code after confirming', () => {
        renderPanel();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invite.newCode' })
        );
        const dialog = screen.getByRole('dialog');
        expect(dialog.textContent).toContain('classes.invite.newCodeBody');
        fireEvent.click(
            within(dialog).getByRole('button', {
                name: 'classes.invite.newCode',
            })
        );
        expect(mocks.regenerate).toHaveBeenCalledTimes(1);
    });

    it('does nothing when the confirm is cancelled', async () => {
        renderPanel();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.invite.newCode' })
        );
        fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(mocks.regenerate).not.toHaveBeenCalled();
    });

    it('offers to revoke the active student invite links with a new code', () => {
        mocks.invites = [
            invite('student'),
            invite('student'),
            invite('co_teacher'),
            invite('student', 'expired'),
        ];
        renderPanel();
        const dialog = openNewCodeDialog();
        const box = within(dialog).getByRole('checkbox', {
            name: 'classes.invite.revokeStudentInvites:{"count":2}',
        }) as HTMLInputElement;
        expect(box.checked).toBe(false);
        expect(dialog.textContent).toContain(
            'classes.invite.revokeStudentInvitesHint'
        );
        fireEvent.click(box);
        confirmNewCode(dialog);
        expect(mocks.regenerate.mock.calls[0]![0]).toEqual({
            revokeStudentInvites: true,
        });
    });

    it('makes a new code without revoking by default', () => {
        mocks.invites = [invite('student')];
        renderPanel();
        confirmNewCode(openNewCodeDialog());
        expect(mocks.regenerate.mock.calls[0]![0]).toEqual({
            revokeStudentInvites: false,
        });
    });

    it('hides the option when no student invite link is active', () => {
        mocks.invites = [
            invite('co_teacher'),
            invite('student', 'expired'),
            invite('student', 'used_up'),
        ];
        renderPanel();
        const dialog = openNewCodeDialog();
        expect(within(dialog).queryByRole('checkbox')).toBeNull();
    });

    it('starts the option unticked each time the dialog opens', async () => {
        mocks.invites = [invite('student')];
        renderPanel();
        let dialog = openNewCodeDialog();
        fireEvent.click(within(dialog).getByRole('checkbox'));
        fireEvent.click(
            within(dialog).getByRole('button', { name: 'buttons.cancel' })
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        dialog = openNewCodeDialog();
        expect(
            (within(dialog).getByRole('checkbox') as HTMLInputElement).checked
        ).toBe(false);
    });

    it('refreshes the invite links when the dialog opens', () => {
        renderPanel();
        openNewCodeDialog();
        expect(mocks.refetchInvites).toHaveBeenCalledTimes(1);
    });

    it('turns joining with the code off', () => {
        renderPanel();
        fireEvent.click(
            screen.getByRole('checkbox', {
                name: 'classes.invite.codeEnabled',
            })
        );
        expect(mocks.settings).toHaveBeenCalledWith(
            { enabled: false },
            expect.anything()
        );
    });

    it('sets an expiry and shows its date', () => {
        const at = new Date(Date.now() + 86_400_000);
        renderPanel({ joinCodeExpiresAt: at.toISOString() });
        expect(
            screen.getByText(
                `classes.invite.expiresOn:${JSON.stringify({ date: at.toLocaleString() })}`
            )
        ).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
        fireEvent.click(
            screen.getByRole('button', {
                name: 'classes.invite.changeExpiry',
            })
        );
        fireEvent.click(
            screen.getByRole('menuitem', {
                name: 'classes.invite.days:{"count":7}',
            })
        );
        expect(mocks.settings).toHaveBeenCalledWith(
            { expiresInDays: 7 },
            expect.anything()
        );
    });

    it('clears the expiry with Never', () => {
        renderPanel({
            joinCodeExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        });
        fireEvent.click(
            screen.getByRole('button', {
                name: 'classes.invite.changeExpiry',
            })
        );
        fireEvent.click(
            screen.getByRole('menuitem', { name: 'classes.invite.never' })
        );
        expect(mocks.settings).toHaveBeenCalledWith(
            { expiresInDays: null },
            expect.anything()
        );
    });

    it('says the code is expired', () => {
        renderPanel({
            joinCodeExpiresAt: new Date(Date.now() - 1000).toISOString(),
        });
        expect(screen.getByText('classes.invite.expired')).toBeTruthy();
        expect(screen.getByText('classes.invite.codeClosed')).toBeTruthy();
    });

    it('says nobody can join while the code is off', () => {
        renderPanel({ joinCodeEnabled: false });
        expect(screen.getByText('classes.invite.codeClosed')).toBeTruthy();
        expect(
            (
                screen.getByRole('checkbox', {
                    name: 'classes.invite.codeEnabled',
                }) as HTMLInputElement
            ).checked
        ).toBe(false);
    });

    it('holds the other join controls while a new code is on its way', () => {
        mocks.regenerating = true;
        renderPanel();
        expect(
            (
                screen.getByRole('checkbox', {
                    name: 'classes.invite.codeEnabled',
                }) as HTMLInputElement
            ).disabled
        ).toBe(true);
        expect(
            (
                screen.getByRole('button', {
                    name: 'classes.invite.changeExpiry',
                }) as HTMLButtonElement
            ).disabled
        ).toBe(true);
    });
});
