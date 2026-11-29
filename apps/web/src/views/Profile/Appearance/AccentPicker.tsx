import { Check } from '@mui/icons-material';
import { Box, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { resolveAccent } from 'shared/theme/prefs';
import { THEMES } from 'shared/theme/registry';
import type { ThemeId } from 'shared/theme/themeIds';
import { useTheme } from 'shared/theme/useTheme';
import { focusRing, hiddenInput, resetFieldset } from './appearanceStyles';
import { accentLabel } from './themeLabels';

const Swatch = styled('label', {
    shouldForwardProp: (prop) => prop !== 'checked' && prop !== 'colour',
})<{ checked: boolean; colour: string }>(({ theme, checked, colour }) => ({
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '2rem',
    height: '2rem',
    borderRadius: '50%',
    cursor: 'pointer',
    backgroundColor: colour,
    border: `2px solid ${theme.palette.divider}`,
    ...(checked && {
        outline: `2px solid ${theme.palette.text.primary}`,
        outlineOffset: 2,
    }),
    ...focusRing(theme),
}));

type Props = {
    themeId: ThemeId;
    name: string;
};

const AccentPicker = ({ themeId, name }: Props) => {
    const { t } = useTranslation();
    const { prefs, setThemePrefs } = useTheme();
    const def = THEMES[themeId];
    if (def.accents.length <= 1) return null;
    const selected = resolveAccent(prefs, themeId);

    return (
        <Box component="fieldset" sx={resetFieldset}>
            <Typography
                component="legend"
                variant="body2"
                fontWeight={600}
                sx={{ mb: '0.5rem' }}
            >
                {t('profile.accentColor')}
            </Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {def.accents.map((accent) => {
                    const label = accentLabel(accent, t);
                    const checked = accent.id === selected;
                    return (
                        <Swatch
                            key={accent.id}
                            title={label}
                            checked={checked}
                            colour={accent.main}
                        >
                            <Box
                                component="input"
                                type="radio"
                                name={name}
                                value={accent.id}
                                aria-label={label}
                                checked={checked}
                                onChange={() =>
                                    setThemePrefs({
                                        themeAccents: { [themeId]: accent.id },
                                    })
                                }
                                sx={hiddenInput}
                            />
                            {checked && (
                                <Check
                                    aria-hidden
                                    fontSize="small"
                                    sx={{
                                        color: (theme) =>
                                            theme.palette.getContrastText(
                                                accent.main
                                            ),
                                    }}
                                />
                            )}
                        </Swatch>
                    );
                })}
            </Box>
        </Box>
    );
};

export default AccentPicker;
