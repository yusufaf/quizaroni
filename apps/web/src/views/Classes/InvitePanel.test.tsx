// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'react-toastify';
import InvitePanel from './InvitePanel';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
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

beforeEach(() => {
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
});

afterEach(() => {
    vi.unstubAllGlobals();
    window.getSelection()?.removeAllRanges();
});

const renderPanel = () =>
    render(<InvitePanel name="Biology" code="ABCDEFGH" />);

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
});
