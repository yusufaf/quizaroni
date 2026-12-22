import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
    alpha,
    createTheme,
    getContrastRatio,
    type Theme,
} from '@mui/material/styles';
import { createAppTheme } from './createAppTheme';
import { ratio } from './contrast';
import { assertContrast } from './contrastTestUtils';
import { QUIZARONI_DARK, QUIZARONI_LIGHT } from './registry';
import type { ThemeDefinition } from './tokens';

const plain = (overrides: Partial<ThemeDefinition> = {}): ThemeDefinition => ({
    ...QUIZARONI_LIGHT,
    accents: [{ id: 'a', main: '#ffa000' }],
    defaultAccent: 'a',
    ...overrides,
});

// Catppuccin Latte's bg, paper and mauve.
const LATTE_LIKE: Partial<ThemeDefinition> = {
    tokens: { ...QUIZARONI_LIGHT.tokens, bg: '#e6e9ef', paper: '#eff1f5' },
    accents: [{ id: 'a', main: '#8839ef' }],
};

type StyleRecord = Record<string, unknown> & {
    '&:hover'?: Record<string, unknown>;
};

const focusRoot = (t: Theme) =>
    t.components?.MuiButtonBase?.styleOverrides?.root as
        | Record<string, Record<string, unknown>>
        | undefined;

const INSET_FOCUS =
    '&.MuiTab-root.Mui-focusVisible, &.MuiMenuItem-root.Mui-focusVisible, &.MuiListItemButton-root.Mui-focusVisible, &.MuiSwitch-switchBase.Mui-focusVisible';

const buttonOverride = (t: Theme, key: 'textPrimary' | 'containedPrimary'): StyleRecord =>
    (t.components?.MuiButton?.styleOverrides?.[key] ?? {}) as StyleRecord;

const expectReadableTextHover = (t: Theme, bases: string[]) => {
    const text = buttonOverride(t, 'textPrimary');
    const hover = text['&:hover'] ?? {};
    const label = String(hover.color ?? text.color);
    for (const base of bases) {
        expect(
            ratio(label, String(hover.backgroundColor), base)
        ).toBeGreaterThanOrEqual(4.5);
    }
};

afterEach(() => {
    vi.restoreAllMocks();
});

describe('createAppTheme', () => {
    it('derives accent text that meets 4.5:1 on bg, paper and the hover tint', () => {
        const t = createAppTheme(plain());
        const { primaryText } = t.palette.other;
        for (const b of ['#f5f5f7', '#ffffff', alpha('#ffa000', 0.08)]) {
            assertContrast(primaryText, b, 4.5, '#ffffff');
        }
        expect(primaryText).not.toBe('#ffa000');
    });

    it('high-contrast themes get 7:1 text and a focus outline', () => {
        const t = createAppTheme(plain({ highContrast: true }));
        expect(
            ratio(t.palette.other.primaryText, '#ffffff')
        ).toBeGreaterThanOrEqual(7);
        const root = t.components?.MuiButtonBase?.styleOverrides?.root as
            | Record<string, Record<string, unknown>>
            | undefined;
        expect(String(root?.['&.Mui-focusVisible']?.outline)).toMatch(
            /^3px solid /
        );
    });

    it('uses the readable accent for primary and keeps main for fills', () => {
        const t = createAppTheme(QUIZARONI_LIGHT);
        expect(t.palette.primary.main).toBe(t.palette.other.primaryText);
        expect(t.palette.other.accentFill.main).toBe('#ffa000');
        expect(buttonOverride(t, 'containedPrimary').backgroundColor).toBe('#ffa000');
    });

    it('every theme gets a 2px focus outline in the accent text colour', () => {
        for (const def of [QUIZARONI_LIGHT, QUIZARONI_DARK]) {
            const t = createAppTheme(def);
            expect(focusRoot(t)?.['&.Mui-focusVisible']).toEqual({
                outline: `2px solid ${t.palette.other.primaryText}`,
                outlineOffset: '2px',
            });
        }
    });

    it('insets the focus outline on tabs, menu items, list buttons and switches', () => {
        expect(
            focusRoot(createAppTheme(QUIZARONI_LIGHT))?.[INSET_FOCUS]
        ).toEqual({ outlineOffset: '-2px' });
        expect(
            focusRoot(createAppTheme(plain({ highContrast: true })))?.[INSET_FOCUS]
        ).toEqual({ outlineOffset: '-3px' });
    });

    it('unknown accentId falls back to defaultAccent', () => {
        const def = plain({
            accents: [
                { id: 'a', main: '#ffa000' },
                { id: 'b', main: '#1976d2' },
            ],
            defaultAccent: 'b',
        });
        expect(
            createAppTheme(def, 'zzz').palette.other.accentFill.main
        ).toBe('#1976d2');
    });

    it('starts from the MUI status colours without tokens.status', () => {
        const def = plain({
            tokens: { ...QUIZARONI_DARK.tokens, status: undefined },
        });
        // Already readable on dark, so the contrast fix leaves it as it is.
        expect(createAppTheme(def).palette.success.main).toBe(
            createTheme({ palette: { mode: 'dark' } }).palette.success.main
        );
    });

    it('corrects supplied status colours', () => {
        const t = createAppTheme(
            plain({
                tokens: {
                    ...QUIZARONI_LIGHT.tokens,
                    status: { warning: '#ffeb3b' },
                },
            })
        );
        expect(t.palette.warning.main).not.toBe('#ffeb3b');
        expect(ratio(t.palette.warning.main, '#ffffff')).toBeGreaterThanOrEqual(
            4.5
        );
    });

    it('derives ink, contrastText and buttonText when the accent omits them', () => {
        const t = createAppTheme(plain());
        const { accentFill } = t.palette.other;
        expect(
            getContrastRatio(accentFill.contrastText, '#ffa000')
        ).toBeGreaterThanOrEqual(4.5);
        expect(
            getContrastRatio(
                t.palette.primary.contrastText,
                t.palette.primary.main
            )
        ).toBeGreaterThanOrEqual(4.5);
        const text = t.components?.MuiButton?.styleOverrides?.textPrimary as
            | Record<string, unknown>
            | undefined;
        expect(text?.color).toBe(t.palette.other.primaryText);
    });

    it('derives a hover that keeps the ink contrast', () => {
        const contained = buttonOverride(
            createAppTheme(plain(LATTE_LIKE)),
            'containedPrimary'
        );
        const ink = String(contained.color);
        const onHover = ratio(
            ink,
            String(contained['&:hover']?.backgroundColor)
        );
        expect(onHover).toBeGreaterThanOrEqual(ratio(ink, '#8839ef'));
        expect(onHover).toBeGreaterThanOrEqual(4.5);
    });

    it('keeps text-button labels readable on the hover tint (light)', () => {
        expectReadableTextHover(createAppTheme(plain(LATTE_LIKE)), [
            '#e6e9ef',
            '#eff1f5',
        ]);
    });

    it('keeps text-button labels readable on the hover tint (dark)', () => {
        const t = createAppTheme(
            plain({
                tokens: {
                    ...QUIZARONI_DARK.tokens,
                    bg: '#2e3440',
                    paper: '#3b4252',
                },
                accents: [{ id: 'a', main: '#d08770' }],
            })
        );
        expectReadableTextHover(t, ['#2e3440', '#3b4252']);
    });

    it('never throws on a broken definition and falls back to Quizaroni', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const t = createAppTheme(
            plain({ accents: [{ id: 'a', main: 'not-a-colour' }] })
        );
        expect(t.palette.other.accentFill.main).toBe('#ffa000');
        expect(warn).toHaveBeenCalled();
    });
});
