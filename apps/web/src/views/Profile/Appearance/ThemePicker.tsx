import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
    THEME_FAMILIES,
    THEME_FAMILY_LABELS,
    THEMES,
} from 'shared/theme/registry';
import type { ThemeId } from 'shared/theme/themeIds';
import type { ThemeMode } from 'shared/theme/tokens';
import AccentPicker from './AccentPicker';
import { resetFieldset } from './appearanceStyles';
import ThemeCard from './ThemeCard';
import { displayName } from './themeLabels';

type Props<Id extends ThemeId> = {
    slot: ThemeMode;
    ids: readonly Id[];
    selected: Id;
    /** false when the app is in the other mode, so this pick isn't showing */
    active: boolean;
    onSelect: (id: Id) => void;
};

// All cards in a slot share one radio name, so arrow keys move across families.
const ThemePicker = <Id extends ThemeId>({
    slot,
    ids,
    selected,
    active,
    onSelect,
}: Props<Id>) => {
    const { t } = useTranslation();
    const hintId = `theme-${slot}-hint`;
    const groups = THEME_FAMILIES.map((family) => ({
        family,
        ids: ids.filter((id) => THEMES[id].family === family),
    })).filter((group) => group.ids.length > 0);

    return (
        <Box
            component="fieldset"
            aria-describedby={active ? undefined : hintId}
            sx={{
                ...resetFieldset,
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
                width: '100%',
            }}
        >
            <Typography
                component="legend"
                variant="subtitle1"
                fontWeight={600}
                sx={{ mb: '0.25rem' }}
            >
                {t(
                    slot === 'light'
                        ? 'profile.lightTheme'
                        : 'profile.darkTheme'
                )}
            </Typography>
            {!active && (
                <Typography variant="body2" color="text.secondary" id={hintId}>
                    {t('profile.slotInactiveHint')}
                </Typography>
            )}
            {groups.map(({ family, ids: familyIds }) => {
                const headingId = `theme-${slot}-${family}`;
                return (
                    <div key={family} role="group" aria-labelledby={headingId}>
                        <Typography
                            variant="overline"
                            component="div"
                            id={headingId}
                            color="text.secondary"
                        >
                            {displayName(
                                THEME_FAMILY_LABELS[family],
                                t,
                                family
                            )}
                        </Typography>
                        <Box
                            sx={{
                                display: 'grid',
                                gridTemplateColumns:
                                    'repeat(auto-fill, minmax(8.5rem, 1fr))',
                                gap: '0.75rem',
                            }}
                        >
                            {familyIds.map((id) => (
                                <ThemeCard
                                    key={id}
                                    themeId={id}
                                    name={`theme-${slot}`}
                                    checked={id === selected}
                                    onSelect={() => onSelect(id)}
                                />
                            ))}
                        </Box>
                    </div>
                );
            })}
            <AccentPicker themeId={selected} name={`accent-${slot}`} />
        </Box>
    );
};

export default ThemePicker;
