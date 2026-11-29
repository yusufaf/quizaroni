import { CheckCircle } from '@mui/icons-material';
import { Box, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { resolveAccent } from 'shared/theme/prefs';
import { THEMES } from 'shared/theme/registry';
import type { ThemeId } from 'shared/theme/themeIds';
import { useTheme } from 'shared/theme/useTheme';
import { focusRing, hiddenInput } from './appearanceStyles';
import { displayName } from './themeLabels';

const Card = styled('label', {
    shouldForwardProp: (prop) => prop !== 'checked',
})<{ checked: boolean }>(({ theme, checked }) => ({
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    padding: '0.5rem',
    border: `1px solid ${checked ? theme.palette.primary.main : theme.palette.divider}`,
    boxShadow: checked ? `0 0 0 1px ${theme.palette.primary.main}` : 'none',
    borderRadius: 8,
    cursor: 'pointer',
    '&:hover': { backgroundColor: theme.palette.action.hover },
    ...focusRing(theme),
}));

type Props = {
    themeId: ThemeId;
    name: string;
    checked: boolean;
    onSelect: () => void;
};

const ThemeCard = ({ themeId, name, checked, onSelect }: Props) => {
    const { t } = useTranslation();
    const { prefs } = useTheme();
    const def = THEMES[themeId];
    const { tokens } = def;
    const accentId = resolveAccent(prefs, themeId);
    // resolveAccent always returns one of def.accents; text is a type-only fallback.
    const pill =
        def.accents.find((a) => a.id === accentId)?.main ?? tokens.text;

    return (
        <Card checked={checked}>
            <Box
                component="input"
                type="radio"
                name={name}
                value={themeId}
                checked={checked}
                onChange={onSelect}
                sx={hiddenInput}
            />
            {/* Built from tokens only; tokens.bg can be rgb(), so no hex maths. */}
            <Box
                aria-hidden
                sx={{
                    height: '3.5rem',
                    p: '0.5rem',
                    borderRadius: 1,
                    backgroundColor: tokens.bg,
                    border: `1px solid ${tokens.border}`,
                }}
            >
                <Box
                    sx={{
                        height: '100%',
                        p: '0.375rem',
                        borderRadius: 0.5,
                        backgroundColor: tokens.paper,
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                    }}
                >
                    <Box
                        sx={{
                            width: '70%',
                            height: 4,
                            borderRadius: 2,
                            backgroundColor: tokens.text,
                        }}
                    />
                    <Box
                        sx={{
                            width: '45%',
                            height: 4,
                            borderRadius: 2,
                            backgroundColor: tokens.subtext,
                        }}
                    />
                    <Box
                        sx={{
                            width: '30%',
                            height: 8,
                            borderRadius: 4,
                            backgroundColor: pill,
                        }}
                    />
                </Box>
            </Box>
            <Typography variant="body2">
                {displayName(def, t, def.id)}
            </Typography>
            {checked && (
                <CheckCircle
                    aria-hidden
                    fontSize="small"
                    color="primary"
                    sx={{ position: 'absolute', top: 4, right: 4 }}
                />
            )}
        </Card>
    );
};

export default ThemeCard;
