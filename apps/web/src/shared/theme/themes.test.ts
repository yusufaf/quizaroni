import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { alpha, type Theme } from '@mui/material/styles';
import { ratio } from './contrast';
import { assertContrast } from './contrastTestUtils';
import { createAppTheme } from './createAppTheme';
import { THEMES } from './registry';
import { createDarkTheme, createLightTheme } from './themes';
import type { ThemeDefinition } from './tokens';

describe.each([
    ['light', createLightTheme()],
    ['dark', createDarkTheme()],
])('%s theme primary text', (_name, theme) => {
    const { other, background, action } =
        theme.palette as typeof theme.palette & {
            other: { primaryText: string };
        };

    it('reaches 4.5:1 on paper and default backgrounds', () => {
        assertContrast(other.primaryText, background.paper, 4.5);
        assertContrast(other.primaryText, background.default, 4.5);
    });

    it('reaches 4.5:1 on the hover tint', () => {
        assertContrast(other.primaryText, action.hover, 4.5, background.paper);
    });
});

type Check = {
    pair: string;
    fg: string;
    bg: string;
    base: string;
    min: number;
};

type StyleRecord = Record<string, unknown> & {
    '&:hover'?: Record<string, unknown>;
};

const buttonOverride = (
    t: Theme,
    key: 'textPrimary' | 'containedPrimary'
): StyleRecord =>
    (t.components?.MuiButton?.styleOverrides?.[key] ?? {}) as StyleRecord;

const STATUSES = ['error', 'warning', 'info', 'success'] as const;

// The colour an override gives a selected item, or the one MUI would use.
const selectedColor = (
    t: Theme,
    component: 'MuiMenuItem' | 'MuiToggleButton',
    selector: string
): string => {
    const root = t.components?.[component]?.styleOverrides?.root as
        | Record<string, Record<string, unknown>>
        | undefined;
    return String(root?.[selector]?.color ?? t.palette.text.primary);
};

const focusOutlineColor = (t: Theme): string => {
    const root = t.components?.MuiButtonBase?.styleOverrides?.root as
        | Record<string, Record<string, unknown>>
        | undefined;
    const color = /^\d+px solid (.+)$/.exec(
        String(root?.['&.Mui-focusVisible']?.outline ?? '')
    )?.[1];
    if (!color) throw new Error('theme draws no focus outline');
    return color;
};

// Every rendered text/fill pair the theme produces, measured composited.
const measure = (def: ThemeDefinition, accentId: string): Check[] => {
    const theme = createAppTheme(def, accentId);
    const p = theme.palette;
    const bg = p.background.default;
    const paper = p.background.paper;
    const T = def.highContrast ? 7 : 4.5;
    const contained = buttonOverride(theme, 'containedPrimary');
    const text = buttonOverride(theme, 'textPrimary');
    const textHover = text['&:hover'] ?? {};
    const buttonText = String(text.color);
    const buttonHoverText = String(textHover.color ?? text.color);
    const textHoverBg = String(textHover.backgroundColor);
    const ink = String(contained.color);
    const focus = focusOutlineColor(theme);
    const selected = p.action.selectedOpacity;
    const hover = p.action.hoverOpacity;
    const placeholder = (
        theme.components?.MuiInputBase?.styleOverrides?.input as
            | Record<string, Record<string, unknown>>
            | undefined
    )?.['&::placeholder'];
    const placeholderColor = alpha(
        String(placeholder?.color ?? p.text.primary),
        Number(placeholder?.opacity ?? 0.42)
    );

    const on = (pair: string, fg: string, b: string, min = T, base = paper) => ({
        pair,
        fg,
        bg: b,
        base,
        min,
    });

    return [
        on('text on bg', p.text.primary, bg),
        on('text on paper', p.text.primary, paper),
        on('subtext on bg', p.text.secondary, bg),
        on('subtext on paper', p.text.secondary, paper),
        on('primaryText on bg', p.other.primaryText, bg),
        on('primaryText on paper', p.other.primaryText, paper),
        on('primaryText on hover', p.other.primaryText, p.action.hover),
        on('ink on fill', ink, String(contained.backgroundColor)),
        on(
            'ink on hover',
            ink,
            String(contained['&:hover']?.backgroundColor)
        ),
        on(
            'accentFill label on fill',
            p.other.accentFill.contrastText,
            p.other.accentFill.main
        ),
        on(
            'accentFill label on hover',
            p.other.accentFill.contrastText,
            p.other.accentFill.hover
        ),
        on('contrastText on primary', p.primary.contrastText, p.primary.main),
        on('buttonText on bg', buttonText, bg),
        on('buttonText on paper', buttonText, paper),
        on('buttonText on hover bg', buttonHoverText, textHoverBg, T, bg),
        on('buttonText on hover paper', buttonHoverText, textHoverBg),
        // primary.main is MUI's colour for links, focused labels and
        // color="primary" text, so it is held to the text target.
        on('primary on bg', p.primary.main, bg),
        on('primary on paper', p.primary.main, paper),
        // primary.dark is primary's hover shade, as text and as a fill.
        on('primary.dark on bg', p.primary.dark, bg),
        on('primary.dark on paper', p.primary.dark, paper),
        on('contrastText on primary.dark', p.primary.contrastText, p.primary.dark),
        on('secondary on paper', p.secondary.main, paper, 3),
        // Status colours are text and outlined buttons, with MUI's hover tint,
        // and contained buttons and chips, whose hover fill is `dark`.
        ...STATUSES.flatMap((k) => [
            on(`${k} on bg`, p[k].main, bg),
            on(`${k} on paper`, p[k].main, paper),
            on(`${k} on hover bg`, p[k].main, alpha(p[k].main, hover), T, bg),
            on(`${k} on hover paper`, p[k].main, alpha(p[k].main, hover)),
            // Such as a label marked for deletion.
            on(
                `text on ${k} hover paper`,
                p.text.primary,
                alpha(p[k].main, hover)
            ),
            on(`${k} label on fill`, p[k].contrastText, p[k].main),
            on(`${k} label on hover`, p[k].contrastText, p[k].dark),
        ]),
        ...[bg, paper].flatMap((base) => {
            const where = base === bg ? 'bg' : 'paper';
            const menuText = selectedColor(
                theme,
                'MuiMenuItem',
                '&.Mui-selected'
            );
            const toggleText = selectedColor(
                theme,
                'MuiToggleButton',
                '&.MuiToggleButton-standard.Mui-selected'
            );
            return [
                // The active nav link and selected primary toggle buttons.
                on(
                    `primary on its tint, ${where}`,
                    p.primary.main,
                    alpha(p.primary.main, selected),
                    T,
                    base
                ),
                // Keyboard focus adds to the selected tint.
                on(
                    `selected menu item, ${where}`,
                    menuText,
                    alpha(p.primary.main, selected + p.action.focusOpacity),
                    T,
                    base
                ),
                on(
                    `focused menu item, ${where}`,
                    selectedColor(theme, 'MuiMenuItem', '&.Mui-focusVisible'),
                    p.action.focus,
                    T,
                    base
                ),
                on(
                    `selected toggle, ${where}`,
                    toggleText,
                    alpha(p.text.primary, selected),
                    T,
                    base
                ),
            ];
        }),
        on('placeholder on bg', placeholderColor, bg),
        on('placeholder on paper', placeholderColor, paper),
        on('placeholder on codeBg', placeholderColor, p.other.codeBg),
        on('codeFg on codeBg', p.other.codeFg, p.other.codeBg),
        // The keyboard focus ring sits on bg or paper (WCAG 1.4.11).
        on('focus outline on bg', focus, bg, 3),
        on('focus outline on paper', focus, paper, 3),
    ];
};

const failing = (checks: Check[]) =>
    checks
        .map((c) => ({ ...c, value: ratio(c.fg, c.bg, c.base) }))
        .filter((c) => c.value < c.min);

// Pairs a theme is allowed to fail, by `theme:accent`, each with its issue.
const KNOWN_EXCEPTIONS: Record<string, readonly string[]> = {};

const CASES = Object.values(THEMES).flatMap((def) =>
    def.accents.map((a) => [`${def.id}:${a.id}`, def, a.id] as const)
);

afterEach(() => {
    vi.restoreAllMocks();
});

describe.each(CASES)('%s', (key, def, accentId) => {
    it('meets the contrast matrix', () => {
        const fails = failing(measure(def, accentId));
        const detail = fails
            .map((c) => `${c.pair} ${c.value.toFixed(2)} < ${c.min}`)
            .join('; ');
        expect(fails.map((c) => c.pair).sort(), detail).toEqual(
            [...(KNOWN_EXCEPTIONS[key] ?? [])].sort()
        );
    });

    it('builds without contrast warnings', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        createAppTheme(def, accentId);
        expect(warn).not.toHaveBeenCalled();
    });
});

it('leaves the disabled colour of coloured icon buttons to MUI', () => {
    const root = createLightTheme().components?.MuiIconButton?.styleOverrides
        ?.root as Record<string, unknown>;
    const coloured = Object.keys(root).filter((k) => k.includes('-color'));
    expect(coloured).toHaveLength(6);
    for (const selector of coloured) {
        expect(selector).toContain(':not(.Mui-disabled)');
    }
});

// The accent belongs to primary buttons only: set on the variant, it would
// also paint color="error" and color="inherit" buttons.
it.each(['text', 'contained', 'outlined'] as const)(
    'the %s button override sets no colour for every button',
    (variant) => {
        const styles = JSON.stringify(
            createLightTheme().components?.MuiButton?.styleOverrides?.[variant]
        );
        expect(styles).not.toMatch(/color/i);
    }
);

it('known exceptions still fail', () => {
    for (const [key, pairs] of Object.entries(KNOWN_EXCEPTIONS)) {
        const found = CASES.find(([k]) => k === key);
        expect(found, key).toBeDefined();
        const [, def, accentId] = found!;
        const checks = measure(def, accentId);
        for (const pair of pairs) {
            const check = checks.find((c) => c.pair === pair);
            expect(check, `${key} ${pair}`).toBeDefined();
            expect(
                ratio(check!.fg, check!.bg, check!.base),
                `${key} ${pair}`
            ).toBeLessThan(check!.min);
        }
    }
});
