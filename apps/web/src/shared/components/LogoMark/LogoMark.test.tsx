// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it } from 'vite-plus/test';
import { createAppTheme } from 'shared/theme/createAppTheme';
import { THEMES } from 'shared/theme/registry';
import LogoMark from './LogoMark';

const renderLogo = (themeId: keyof typeof THEMES) => {
    const theme = createAppTheme(THEMES[themeId]);
    const { container } = render(
        <ThemeProvider theme={theme}>
            <LogoMark label="Quizaroni logo" />
        </ThemeProvider>
    );
    const fill = (part: string) =>
        getComputedStyle(container.querySelector(part)!).fill;
    return { theme, fill };
};

describe('LogoMark', () => {
    it('is an image with a name', () => {
        renderLogo('quizaroni-light');
        expect(
            screen.getByRole('img', { name: 'Quizaroni logo' })
        ).toBeTruthy();
    });

    it('has no filled areas in high contrast, card included', () => {
        const { theme, fill } = renderLogo('high-contrast-dark');
        // jsdom keeps the var(), so this reads its fallback.
        const surface = theme.palette.background.paper;
        expect(fill('.pasta-card')).toContain(surface);
        expect(fill('.pasta-fill')).toContain(surface);
    });
});
