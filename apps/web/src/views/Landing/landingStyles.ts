import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { BODY_FONT, DISPLAY_FONT } from 'shared/theme/fonts';
import { PASTA_GOLD, PASTA_INK } from 'shared/theme/pasta';

export const CONTENT = {
    boxSizing: 'border-box',
    maxWidth: '80rem',
    marginX: 'auto',
    paddingX: { xs: '1.25rem', md: '2.5rem' },
} as const;

/** From here up there is room for the macaroni that bends down the page. */
export const BENT_TUBE = '@media (min-width: 1280px)';

const sizes = {
    h1: { min: 2, fluid: 11.5, max: 5.75 },
    h2: { min: 1.875, fluid: 8.7, max: 3.375 },
    closing: { min: 1.875, fluid: 8.2, max: 2.875 },
};

/** Headline styles that follow the visitor's font size setting. */
export const useHeadline = (size: keyof typeof sizes) => {
    const theme = useTheme();
    const { i18n } = useTranslation();
    // The display font has no Japanese letters, only digits that would stand
    // out among them. Smaller, because every character is full width.
    const japanese = i18n.resolvedLanguage === 'ja';
    const scale =
        (Number(theme.typography.fontSize) / 15) * (japanese ? 0.74 : 1);
    const { min, fluid, max } = sizes[size];
    const rem = (value: number) => `${+(value * scale).toFixed(3)}rem`;
    return {
        margin: 0,
        fontFamily: japanese ? BODY_FONT : DISPLAY_FONT,
        fontWeight: japanese ? 800 : 400,
        fontSize: `clamp(${rem(min)}, ${+(fluid * scale).toFixed(2)}vw, ${rem(max)})`,
        lineHeight: japanese ? 1.25 : 1.05,
        letterSpacing: 0,
        hyphens: 'auto',
        overflowWrap: 'break-word',
        textWrap: 'balance',
    } as const;
};

/**
 * The hero is gold in Quizaroni Light only: the other themes are somebody
 * else's colours, or dark.
 */
export const useHeroColors = () => {
    const { palette } = useTheme();
    if (palette.other.themeId === 'quizaroni-light') {
        return {
            field: PASTA_GOLD,
            ink: PASTA_INK,
            button: PASTA_INK,
            buttonHover: '#3b3d46',
            buttonText: '#ffffff',
        };
    }
    return {
        field: palette.background.default,
        ink: palette.text.primary,
        button: palette.other.accentFill.main,
        buttonHover: palette.other.accentFill.hover,
        buttonText: palette.other.accentFill.contrastText,
    };
};
