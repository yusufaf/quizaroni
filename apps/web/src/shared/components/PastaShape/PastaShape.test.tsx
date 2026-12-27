// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it } from 'vite-plus/test';
import { ratio } from 'shared/theme/contrast';
import { createAppTheme } from 'shared/theme/createAppTheme';
import { PASTA_GOLD, PASTA_INK } from 'shared/theme/pasta';
import { THEMES } from 'shared/theme/registry';
import { normColor } from 'shared/theme/themeTestUtils';
import { DRAWINGS, type PastaShapeName } from './drawings';
import PastaShape from './PastaShape';

const themes = Object.entries(THEMES).map(
    ([id, def]) => [id, createAppTheme(def)] as const
);

const filled = (themeId: keyof typeof THEMES) => {
    const { container } = render(
        <ThemeProvider theme={createAppTheme(THEMES[themeId])}>
            <PastaShape name="ravioli" />
        </ThemeProvider>
    );
    return normColor(
        getComputedStyle(container.querySelector('.pasta-fill')!).fill
    );
};

describe('PastaShape', () => {
    it.each(Object.keys(DRAWINGS) as PastaShapeName[])(
        'hides %s from assistive technology',
        (name) => {
            const { container } = render(
                <ThemeProvider
                    theme={createAppTheme(THEMES['quizaroni-light'])}
                >
                    <PastaShape name={name} />
                </ThemeProvider>
            );
            expect(
                container.querySelector('svg')?.getAttribute('aria-hidden')
            ).toBe('true');
        }
    );

    it.each(themes)('has a 3:1 outline in %s', (_id, theme) => {
        const { background, text } = theme.palette;
        for (const surface of [background.default, background.paper]) {
            expect(ratio(text.primary, surface)).toBeGreaterThanOrEqual(3);
        }
    });

    it('has 3:1 detail on the gold', () => {
        expect(ratio(PASTA_INK, PASTA_GOLD)).toBeGreaterThanOrEqual(3);
    });

    it('drops the gold in high contrast', () => {
        expect(filled('quizaroni-light')).toBe(normColor(PASTA_GOLD));
        expect(filled('high-contrast-light')).not.toBe(normColor(PASTA_GOLD));
    });
});
