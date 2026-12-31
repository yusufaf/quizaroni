// @vitest-environment jsdom
import { Dialog } from '@mui/material';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import HelpTooltip from './HelpTooltip';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (_key: string, { setting }: { setting: string }) =>
            `About ${setting}`,
    }),
}));

const onClose = vi.fn();

const renderInDialog = () => {
    render(
        <Dialog open onClose={onClose}>
            <HelpTooltip label="Card Count" text="How many cards." />
            <button>Other</button>
        </Dialog>
    );
    return screen.getByRole('button', { name: 'About Card Count' });
};

const waitUntilClosed = () =>
    vi.waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

const pressEscape = () =>
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

describe('HelpTooltip', () => {
    beforeEach(() => onClose.mockClear());

    it('describes the button while the tooltip is closed', () => {
        const button = renderInDialog();
        const id = button.getAttribute('aria-describedby')!;
        expect(document.getElementById(id)!.textContent).toBe(
            'How many cards.'
        );
        expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('opens on click, stays open on another, and closes on one outside', async () => {
        const button = renderInDialog();
        // ClickAwayListener ignores clicks until the task after it mounts.
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
        fireEvent.click(button);
        expect(screen.getByRole('tooltip').textContent).toBe('How many cards.');
        fireEvent.click(button);
        expect(screen.getByRole('tooltip')).toBeTruthy();
        fireEvent.click(screen.getByText('Other'));
        await waitUntilClosed();
    });

    it('closes when the dialog scrolls', async () => {
        const button = renderInDialog();
        fireEvent.click(button);
        expect(screen.getByRole('tooltip')).toBeTruthy();
        fireEvent.scroll(screen.getByRole('dialog'));
        await waitUntilClosed();
    });

    it('opens on keyboard focus, and Escape leaves the dialog open', async () => {
        const button = renderInDialog();
        fireEvent.keyDown(document.body, { key: 'Tab' });
        act(() => button.focus());
        await screen.findByRole('tooltip');

        pressEscape();
        await waitUntilClosed();
        expect(onClose).not.toHaveBeenCalled();

        pressEscape();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('opens on hover, and Escape leaves the dialog open with the focus elsewhere', async () => {
        const button = renderInDialog();
        fireEvent.mouseOver(button);
        await screen.findByRole('tooltip');
        expect(document.activeElement).not.toBe(button);

        pressEscape();
        await waitUntilClosed();
        expect(onClose).not.toHaveBeenCalled();
    });
});
