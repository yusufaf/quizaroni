import type {} from '@mui/x-data-grid/themeAugmentation';
import {
    alpha,
    createTheme,
    darken,
    lighten,
    type Theme,
    type ThemeOptions,
} from '@mui/material/styles';
import { devWarn, ensureContrast, over, pickOnColor, ratio } from './contrast';
import { BODY_FONT } from './fonts';
import { QUIZARONI_DARK, QUIZARONI_LIGHT } from './registry';
import type { PaletteOther, ThemeDefinition, ThemeMode } from './tokens';

const GOLD = '#FFDF00';
const TEXT_HOVER_ALPHA = 0.1;
// MUI's action opacities, which it uses to tint hovered and selected items.
const HOVER_TINT: Record<ThemeMode, number> = { light: 0.04, dark: 0.08 };
const SELECTED_TINT: Record<ThemeMode, number> = { light: 0.08, dark: 0.16 };
const FOCUS_TINT = 0.12;

const STATUS_KEYS = ['error', 'warning', 'info', 'success'] as const;
type StatusKey = (typeof STATUS_KEYS)[number];

// MUI's own status colours, for themes that don't set them.
const DEFAULT_STATUS: Record<ThemeMode, Record<StatusKey, string>> = {
    light: {
        error: '#d32f2f',
        warning: '#ed6c02',
        info: '#0288d1',
        success: '#2e7d32',
    },
    dark: {
        error: '#f44336',
        warning: '#ffa726',
        info: '#29b6f6',
        success: '#66bb6a',
    },
};

// MUI Typography base configuration with scale multiplier
const getBaseTypography = (scale: number = 1) => ({
    fontFamily: BODY_FONT,
    fontSize: 15 * scale,
    h1: { fontSize: `${2.5 * scale}rem`, fontWeight: 700 },
    h2: { fontSize: `${2 * scale}rem`, fontWeight: 700 },
    h3: { fontSize: `${1.75 * scale}rem`, fontWeight: 700 },
    h4: { fontSize: `${1.5 * scale}rem`, fontWeight: 700 },
    h5: { fontSize: `${1.3125 * scale}rem`, fontWeight: 700 },
    h6: { fontSize: `${1.1875 * scale}rem`, fontWeight: 700 },
    body1: { fontSize: `${1.0625 * scale}rem` },
    body2: { fontSize: `${0.9375 * scale}rem` },
    subtitle1: { fontSize: `${1.0625 * scale}rem`, fontWeight: 600 },
    subtitle2: { fontSize: `${0.9375 * scale}rem`, fontWeight: 600 },
    button: { fontSize: `${0.9375 * scale}rem`, fontWeight: 600 },
    caption: { fontSize: `${0.8125 * scale}rem` },
    overline: {
        fontSize: `${0.9375 * scale}rem`,
        fontWeight: 600,
        letterSpacing: 0,
        textTransform: 'none' as const,
    },
});

// Panels have an edge instead of a shadow. Only what floats over the page has
// one: dialogs and menus (MUI's own), and the two below.
const FLOATING_SHADOW: Record<ThemeMode, string> = {
    light: '0 0.5rem 1.5rem rgba(0, 0, 0, 0.12), 0 0.25rem 0.75rem rgba(0, 0, 0, 0.08)',
    dark: '0 0.5rem 1.5rem rgba(0, 0, 0, 0.4), 0 0.25rem 0.75rem rgba(0, 0, 0, 0.25)',
};

const CONTROL_RADIUS = '0.625rem';
const PANEL_RADIUS = '0.875rem';

// Keeps `fg` readable on bg and paper once `tint` is laid over them.
const ensureOnTint = (
    fg: string,
    tint: string,
    tintAlpha: number,
    bases: readonly string[],
    min: number
): string =>
    ensureContrast(
        fg,
        bases.map((base) => over(alpha(tint, tintAlpha), base)),
        min
    );

// The same for a colour on a tint of itself. Correcting the colour changes the
// tint too, so repeat until it holds.
const ensureOnOwnTint = (
    color: string,
    tintAlpha: number,
    bases: readonly string[],
    min: number
): string => {
    let current = color;
    for (let i = 0; i < 10; i++) {
        const next = ensureOnTint(current, current, tintAlpha, bases, min);
        if (next === current) break;
        current = next;
    }
    return current;
};

// A status colour is text and outlines (`main` on bg or paper, with MUI's hover
// tint) and a fill (`contrastText` on `main`, or on `dark` when hovered).
const resolveStatus = (value: string, def: ThemeDefinition) => {
    const { bg, paper, mode } = def.tokens;
    const min = def.highContrast ? 7 : 4.5;
    const main = ensureOnOwnTint(
        ensureContrast(value, [bg, paper], min),
        HOVER_TINT[mode],
        [bg, paper],
        min
    );
    const contrastText = pickOnColor(main, ['#ffffff', paper, bg], min);
    return {
        main,
        contrastText,
        dark: [darken(main, 0.15), lighten(main, 0.15)].reduce((a, b) =>
            ratio(contrastText, b) > ratio(contrastText, a) ? b : a
        ),
    };
};

interface ResolvedAccent {
    main: string;
    light: string;
    dark: string;
    hover: string;
    ink: string;
    contrastText: string;
    text: string;
    buttonText: string;
    buttonHoverText: string;
}

// Explicit ink, contrastText and buttonText are trusted as given; derived ones
// are picked for contrast. Explicit text still goes through ensureContrast.
const resolveAccent = (
    def: ThemeDefinition,
    accentId?: string
): ResolvedAccent => {
    const find = (id?: string) => def.accents.find((a) => a.id === id);
    const accent = find(accentId) ?? find(def.defaultAccent) ?? def.accents[0];
    if (!accent) throw new Error('theme has no accents');

    const { main } = accent;
    const { bg, paper, mode } = def.tokens;
    const min = def.highContrast ? 7 : 4.5;
    // Text buttons tint their hover fill with main, over bg or paper.
    const hoverTints = [
        over(alpha(main, TEXT_HOVER_ALPHA), bg),
        over(alpha(main, TEXT_HOVER_ALPHA), paper),
    ];
    const onSurfaces = ensureContrast(
        accent.text ?? main,
        [bg, paper, alpha(main, 0.08), ...hoverTints],
        min,
        paper
    );
    // The active nav link and selected toggles sit on a tint of `text` itself.
    const text = ensureOnOwnTint(
        onSurfaces,
        SELECTED_TINT[mode],
        [bg, paper],
        min
    );
    const ink = accent.ink ?? pickOnColor(main, [paper, bg], min);
    const light = accent.light ?? lighten(main, 0.2);
    const buttonText = accent.buttonText ?? text;
    return {
        main,
        light,
        // primary.dark is the hover shade of primary.main (StyledLink's hover
        // text, a clickable filled Chip's hover), so it follows `text` and
        // stays readable on bg and paper.
        dark: ensureContrast(
            text === main
                ? (accent.dark ?? darken(main, 0.3))
                : darken(text, 0.2),
            [bg, paper],
            min,
            paper
        ),
        // Move the hover fill away from the ink so the label keeps its contrast.
        hover:
            accent.hover ??
            [darken(main, 0.1), lighten(main, 0.1)].reduce((a, b) =>
                ratio(ink, b) > ratio(ink, a) ? b : a
            ),
        ink,
        // palette.primary.main is `text`, so its label is picked against that.
        contrastText:
            accent.contrastText ?? pickOnColor(text, [ink, paper, bg], min),
        text,
        buttonText,
        // Dark text buttons brighten to `light` on hover.
        buttonHoverText:
            mode === 'dark'
                ? ensureContrast(light, hoverTints, min)
                : buttonText,
    };
};

const buildThemeOptions = (
    def: ThemeDefinition,
    accentId?: string,
    fontScale = 1
): ThemeOptions => {
    const t = def.tokens;
    const a = resolveAccent(def, accentId);
    const isDark = t.mode === 'dark';
    const focusWidth = def.highContrast ? 3 : 2;
    const floating = { boxShadow: FLOATING_SHADOW[t.mode] };
    // A ring rather than a border, so it takes up no space.
    const edge = { boxShadow: `0 0 0 1px ${t.cardBorder}` };

    const min = def.highContrast ? 7 : 4.5;
    const status = (key: StatusKey) =>
        resolveStatus(t.status?.[key] ?? DEFAULT_STATUS[t.mode][key], def);
    const statusPalette = {
        error: status('error'),
        warning: status('warning'),
        info: status('info'),
        success: status('success'),
    };

    // Body text on a selected row or toggle, whose tint can be strong enough
    // to sink a low-contrast palette such as Solarized Dark.
    const surfaces = [t.bg, t.paper];
    const selectedMenuText = ensureOnTint(
        t.text,
        a.text,
        // MUI adds its focus tint on top of the selected one.
        SELECTED_TINT[t.mode] + FOCUS_TINT,
        surfaces,
        min
    );
    const selectedToggleText = ensureOnTint(
        t.text,
        t.text,
        SELECTED_TINT[t.mode],
        surfaces,
        min
    );
    const placeholder = ensureContrast(
        t.subtext,
        [t.bg, t.paper, t.codeBg ?? t.surface],
        min,
        t.paper
    );

    const other: PaletteOther = {
        gold: { main: GOLD },
        primaryText: a.text,
        accentFill: { main: a.main, hover: a.hover, contrastText: a.ink },
        surface: t.surface,
        themeId: def.id,
        highContrast: def.highContrast ?? false,
        gradientEnd: t.gradientEnd ?? t.surface,
        codeBg: t.codeBg ?? t.surface,
        codeFg: t.codeFg ?? t.text,
    };

    return {
        palette: {
            mode: t.mode,
            // MUI draws links, focused labels, checkboxes, icons and
            // color="primary" text in primary.main, so it is the readable
            // accent. Solid fills use other.accentFill.
            primary: {
                main: a.text,
                light: a.light,
                dark: a.dark,
                contrastText: a.contrastText,
            },
            secondary: { ...t.secondary },
            background: { default: t.bg, paper: t.paper },
            other,
            text: {
                primary: t.text,
                secondary: t.subtext,
                disabled: t.disabled,
            },
            divider: t.border,
            action: {
                active: t.icon,
                hover: alpha(a.main, 0.08),
                selected: alpha(a.main, 0.16),
            },
            ...statusPalette,
        },
        typography: getBaseTypography(fontScale),
        components: {
            MuiCssBaseline: {
                styleOverrides: {
                    body: { backgroundColor: t.bg },
                    // Plain textareas; MUI inputs set their own below.
                    'textarea::placeholder': {
                        color: placeholder,
                        opacity: 1,
                    },
                },
            },
            // MUI fades placeholders to 42% (50% in dark) of the text colour.
            // An input whose label covers the placeholder still hides it.
            MuiInputBase: {
                styleOverrides: {
                    input: {
                        '&::placeholder': { color: placeholder, opacity: 1 },
                    },
                },
            },
            MuiPaper: {
                styleOverrides: {
                    root: { backgroundImage: 'none' },
                    rounded: { borderRadius: PANEL_RADIUS },
                    elevation1: edge,
                    elevation2: edge,
                    elevation3: edge,
                    elevation6: edge,
                },
            },
            MuiCard: {
                styleOverrides: {
                    root: {
                        boxShadow: 'none',
                        border: `1px solid ${t.cardBorder}`,
                    },
                },
            },
            MuiOutlinedInput: {
                styleOverrides: { root: { borderRadius: CONTROL_RADIUS } },
            },
            MuiMenu: {
                styleOverrides: { paper: { borderRadius: CONTROL_RADIUS } },
            },
            // Both float, but on elevations that are flat above.
            MuiAutocomplete: {
                styleOverrides: {
                    paper: { borderRadius: CONTROL_RADIUS, ...floating },
                },
            },
            MuiSnackbarContent: { styleOverrides: { root: floating } },
            MuiButton: {
                defaultProps: { disableElevation: true },
                styleOverrides: {
                    root: {
                        borderRadius: CONTROL_RADIUS,
                        textTransform: 'none' as const,
                    },
                    text: { fontWeight: 600 },
                    contained: { fontWeight: 600 },
                    outlined: { fontWeight: 600 },
                    // Accent colours go on the primary slots only, so
                    // color="error" and color="inherit" keep their own.
                    textPrimary: {
                        color: a.buttonText,
                        '&:hover': {
                            ...(isDark ? { color: a.buttonHoverText } : {}),
                            backgroundColor: alpha(a.main, TEXT_HOVER_ALPHA),
                        },
                    },
                    containedPrimary: {
                        color: a.ink,
                        backgroundColor: a.main,
                        '&:hover': {
                            color: a.ink,
                            backgroundColor: a.hover,
                        },
                    },
                    outlinedPrimary: {
                        borderColor: isDark ? alpha(a.main, 0.5) : a.buttonText,
                        color: a.buttonText,
                        '&:hover': {
                            color: a.ink,
                            backgroundColor: a.main,
                            borderColor: a.main,
                        },
                    },
                },
            },
            MuiIconButton: {
                styleOverrides: {
                    root: {
                        color: t.icon,
                        // Not when disabled: these would outrank MUI's
                        // disabled colour.
                        '&.MuiIconButton-colorPrimary:not(.Mui-disabled)': {
                            color: a.text,
                        },
                        '&:hover': {
                            backgroundColor: alpha(a.main, 0.08),
                            color: a.buttonText,
                        },
                        '&.MuiIconButton-colorInherit:not(.Mui-disabled)': {
                            color: 'inherit',
                        },
                        ...Object.fromEntries(
                            STATUS_KEYS.map((key) => {
                                const cls = `&.MuiIconButton-color${key.charAt(0).toUpperCase()}${key.slice(1)}`;
                                return [
                                    `${cls}:not(.Mui-disabled)`,
                                    { color: statusPalette[key].main },
                                ];
                            })
                        ),
                    },
                },
            },
            MuiChip: {
                styleOverrides: {
                    root: { borderRadius: '0.5rem' },
                    outlined: { borderColor: t.outline },
                    // The label's colour, so it shows on any chip fill. MUI's
                    // default is 26% of the text colour.
                    deleteIcon: {
                        color: 'inherit',
                        opacity: 0.75,
                        '&:hover': { color: 'inherit', opacity: 1 },
                    },
                },
            },
            // MUI's default is the page colour on a fixed grey.
            MuiAvatar: {
                styleOverrides: {
                    colorDefault: { color: t.bg, backgroundColor: t.subtext },
                },
            },
            MuiMenuItem: {
                styleOverrides: {
                    root: {
                        '&.Mui-selected': { color: selectedMenuText },
                        '&.Mui-focusVisible': { color: selectedMenuText },
                    },
                },
            },
            MuiToggleButton: {
                styleOverrides: {
                    root: {
                        '&.MuiToggleButton-standard.Mui-selected': {
                            color: selectedToggleText,
                        },
                    },
                },
            },
            MuiTab: {
                styleOverrides: {
                    root: { '&.Mui-selected': { color: a.buttonText } },
                },
            },
            // A primary Fab is a solid fill, like a contained button.
            MuiFab: {
                styleOverrides: {
                    primary: {
                        color: a.ink,
                        backgroundColor: a.main,
                        '&:hover': { backgroundColor: a.hover },
                    },
                },
            },
            MuiSelect: {
                styleOverrides: {
                    root: {
                        '& .MuiOutlinedInput-notchedOutline': {
                            borderColor: t.outline,
                        },
                    },
                },
            },
            // Only needed when button text differs from main; the Button
            // override already gives main otherwise.
            ...(a.buttonText !== a.main
                ? {
                      MuiDataGrid: {
                          styleOverrides: {
                              toolbarContainer: {
                                  '& .MuiButton-text': { color: a.buttonText },
                              },
                          },
                      },
                  }
                : {}),
            // Every theme draws a focus ring in the readable accent; ButtonBase
            // otherwise relies on a faint ripple (WCAG 2.4.7).
            MuiButtonBase: {
                styleOverrides: {
                    root: {
                        '&.Mui-focusVisible': {
                            outline: `${focusWidth}px solid ${a.text}`,
                            outlineOffset: '2px',
                        },
                        // Tabs, menus, lists and the Switch track clip their
                        // children, so the ring goes inside.
                        '&.MuiTab-root.Mui-focusVisible, &.MuiMenuItem-root.Mui-focusVisible, &.MuiListItemButton-root.Mui-focusVisible, &.MuiSwitch-switchBase.Mui-focusVisible':
                            { outlineOffset: `-${focusWidth}px` },
                    },
                },
            },
        },
    };
};

export const createAppTheme = (
    def: ThemeDefinition,
    accentId?: string,
    fontScale = 1
): Theme => {
    try {
        return createTheme(buildThemeOptions(def, accentId, fontScale));
    } catch (error) {
        devWarn(`createAppTheme(${def?.id}) failed; using Quizaroni`, error);
        const fallback =
            def?.tokens?.mode === 'dark' ? QUIZARONI_DARK : QUIZARONI_LIGHT;
        return createTheme(buildThemeOptions(fallback, undefined, fontScale));
    }
};
