import { ColorLens } from '@mui/icons-material';
import { Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { DARK_THEME_IDS, LIGHT_THEME_IDS } from 'shared/theme/themeIds';
import { useTheme } from 'shared/theme/useTheme';
import { ActionColumn, ActionHeader } from '../ProfileStyles';
import ThemeModeControl from './ThemeModeControl';
import ThemePicker from './ThemePicker';

// Picks save through setThemePrefs; ThemeSync sends them and toasts on failure.
const AppearanceSection = () => {
    const { t } = useTranslation();
    const { prefs, setThemePrefs, isDarkMode } = useTheme();

    return (
        <ActionColumn sx={{ alignSelf: 'stretch' }}>
            <ActionHeader>
                <ColorLens />
                <Typography variant="h6" component="h2">
                    {t('profile.appearance')}
                </Typography>
            </ActionHeader>
            <ThemeModeControl />
            <ThemePicker
                slot="light"
                ids={LIGHT_THEME_IDS}
                selected={prefs.lightTheme}
                active={!isDarkMode}
                onSelect={(lightTheme) => setThemePrefs({ lightTheme })}
            />
            <ThemePicker
                slot="dark"
                ids={DARK_THEME_IDS}
                selected={prefs.darkTheme}
                active={isDarkMode}
                onSelect={(darkTheme) => setThemePrefs({ darkTheme })}
            />
        </ActionColumn>
    );
};

export default AppearanceSection;
