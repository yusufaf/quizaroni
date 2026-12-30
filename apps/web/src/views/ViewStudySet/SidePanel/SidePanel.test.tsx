// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { createLightTheme } from 'theme/themes';
import SidePanel from './SidePanel';
import { stubWidth } from './testUtils';

const muiTheme = createLightTheme();
vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme }) }));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

const Page = () => {
    const [open, setOpen] = useState(false);
    return (
        <ThemeProvider theme={muiTheme}>
            <button onClick={() => setOpen(true)}>From a card</button>
            <h1 tabIndex={-1}>Set</h1>
            <button data-testid="load" onClick={() => setOpen(true)} />
            <SidePanel
                side="right"
                open={open}
                onOpenChange={setOpen}
                title="Notes"
                icon={<svg />}
                closeLabel="Close notes"
                unmountOnClose
            >
                contents
            </SidePanel>
        </ThemeProvider>
    );
};

const show = (wide: boolean) => {
    stubWidth(wide);
    render(<Page />);
};
const tab = () => screen.getByRole('button', { name: 'Notes' });
const collapse = () => screen.getByRole('button', { name: 'Close notes' });

describe('SidePanel on a wide screen', () => {
    it('opens from its tab, which gives way to a named region', async () => {
        show(true);
        expect(tab().getAttribute('aria-expanded')).toBe('false');
        expect(screen.queryByText('contents')).toBeNull();

        fireEvent.click(tab());
        const panel = screen.getByRole('region', { name: 'Notes' });
        expect(screen.queryByRole('button', { name: 'Notes' })).toBeNull();
        expect(collapse().getAttribute('aria-expanded')).toBe('true');
        expect(collapse().getAttribute('aria-controls')).toBe(panel.id);
        await waitFor(() => expect(document.activeElement).toBe(collapse()));

        fireEvent.click(collapse());
        expect(document.activeElement).toBe(tab());
        await waitFor(() => expect(screen.queryByText('contents')).toBeNull());
    });

    it('leaves focus on the card that opened it and returns there', async () => {
        show(true);
        const card = screen.getByText('From a card');
        card.focus();
        fireEvent.click(card);
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(document.activeElement).toBe(card);

        collapse().focus();
        fireEvent.click(collapse());
        expect(document.activeElement).toBe(card);
    });

    it('takes no focus when it opens with the page', async () => {
        show(true);
        const heading = screen.getByRole('heading', { name: 'Set' });
        heading.focus();
        fireEvent.click(screen.getByTestId('load'));
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(document.activeElement).toBe(heading);

        collapse().focus();
        fireEvent.click(collapse());
        expect(document.activeElement).toBe(tab());
    });
});

describe('SidePanel on a narrow screen', () => {
    it('opens a named dialog and gives focus back to its button', async () => {
        show(false);
        expect(tab().getAttribute('aria-haspopup')).toBe('dialog');
        tab().focus();
        fireEvent.click(tab());
        const panel = screen.getByRole('dialog', { name: 'Notes' });
        expect(panel.getAttribute('aria-modal')).toBe('true');
        await waitFor(() => expect(document.activeElement).toBe(collapse()));

        fireEvent.click(collapse());
        await waitFor(() => expect(document.activeElement).toBe(tab()));
    });
});
