import type { ParseKeys } from 'i18next';
import type { ThemeId } from './themeIds';
import type { ThemeFamily } from './registry';

export type ThemeMode = 'light' | 'dark';

export interface PaletteColorTokens {
    main: string;
    light?: string;
    dark?: string;
    contrastText?: string;
}

export interface StatusTokens {
    error?: string;
    warning?: string;
    info?: string;
    success?: string;
}

export interface ThemeTokens {
    mode: ThemeMode;
    /** background.default and the CssBaseline body */
    bg: string;
    /** background.paper */
    paper: string;
    /** a raised tone above paper (palette.other.surface) */
    surface: string;
    text: string;
    subtext: string;
    disabled: string;
    /** action.active and the default IconButton colour */
    icon: string;
    /** divider */
    border: string;
    /** outlined Chip and Select borders */
    outline: string;
    cardBorder: string;
    secondary: PaletteColorTokens;
    /** when absent, MUI's defaults; the factory fixes contrast either way */
    status?: StatusTokens;
    /** defaults to surface */
    gradientEnd?: string;
    /** defaults to surface */
    codeBg?: string;
    /** defaults to text */
    codeFg?: string;
}

export interface AccentOption {
    id: string;
    label?: string;
    labelKey?: ParseKeys<'common'>;
    main: string;
    light?: string;
    dark?: string;
    /** contained button hover background */
    hover?: string;
    /** text on a main or hover fill */
    ink?: string;
    /**
     * accent-coloured text on bg/paper: palette.primary.main and
     * palette.other.primaryText
     */
    text?: string;
    /** palette.primary.contrastText, the label on a text-coloured fill */
    contrastText?: string;
    /** text and outlined buttons, selected Tab, IconButton hover */
    buttonText?: string;
}

export interface ThemeDefinition {
    id: ThemeId;
    name?: string;
    nameKey?: ParseKeys<'common'>;
    family: ThemeFamily;
    tokens: ThemeTokens;
    accents: readonly AccentOption[];
    defaultAccent: string;
    highContrast?: boolean;
}

export interface PaletteOther {
    gold: { main: string };
    primaryText: string;
    /**
     * The accent as a solid fill, with its hover and label colours.
     * palette.primary.main is the readable accent for text and lines, which in
     * some themes is darker or lighter than the brand colour kept here.
     */
    accentFill: { main: string; hover: string; contrastText: string };
    surface: string;
    themeId: ThemeId;
    highContrast: boolean;
    gradientEnd: string;
    codeBg: string;
    codeFg: string;
}
