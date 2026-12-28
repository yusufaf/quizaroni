// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import type { ComponentProps } from 'react';
import { createLightTheme } from 'shared/theme/themes';
import TooltipIconButton from './TooltipIconButton';

const theme = createLightTheme();

const renderButton = (
    props: Partial<ComponentProps<typeof TooltipIconButton>> = {}
) =>
    render(
        <ThemeProvider theme={theme}>
            <TooltipIconButton label="Clear editor" {...props}>
                <svg />
            </TooltipIconButton>
        </ThemeProvider>
    );

describe('TooltipIconButton', () => {
    afterEach(cleanup);

    it('names the button, and not the span around it', () => {
        const { container } = renderButton();
        const button = screen.getByRole('button', { name: 'Clear editor' });
        expect(button.getAttribute('aria-label')).toBe('Clear editor');

        const wrapper = button.parentElement!;
        expect(wrapper.tagName).toBe('SPAN');
        expect(wrapper.getAttribute('aria-label')).toBeNull();
        expect(wrapper.getAttribute('title')).toBe('');
        // One element in the tree is named at all: a second aria-label is
        // what screen readers read out twice.
        expect(container.querySelectorAll('[aria-label]')).toHaveLength(1);
    });

    it('shows the tooltip on hover while keeping the name on the button', async () => {
        const onClick = vi.fn();
        renderButton({ onClick });
        const button = screen.getByRole('button', { name: 'Clear editor' });

        fireEvent.mouseOver(button.parentElement!);
        expect((await screen.findByRole('tooltip')).textContent).toBe(
            'Clear editor'
        );
        expect(button.parentElement!.getAttribute('aria-label')).toBeNull();

        fireEvent.click(button);
        expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('still shows the tooltip when the button is disabled', async () => {
        const onClick = vi.fn();
        renderButton({ disabled: true, onClick });
        const button = screen.getByRole<HTMLButtonElement>('button', {
            name: 'Clear editor',
        });
        expect(button.disabled).toBe(true);

        fireEvent.mouseOver(button.parentElement!);
        expect((await screen.findByRole('tooltip')).textContent).toBe(
            'Clear editor'
        );

        fireEvent.click(button);
        expect(onClick).not.toHaveBeenCalled();
    });
});
