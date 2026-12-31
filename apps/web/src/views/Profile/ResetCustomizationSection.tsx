import { RestartAlt, SettingsBackupRestore } from '@mui/icons-material';
import { Button, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { CUSTOMIZATION_DEFAULTS } from 'shared/constants';
import { useConfirmDestructiveAction } from 'shared/hooks/useConfirmDestructiveAction';
import { RESET_THEME_PREFS } from 'shared/theme/prefs';
import { useTheme } from 'shared/theme/useTheme';
import { useUpdateUserMetadata } from 'state/api/usersAPI';
import { ActionColumn, ActionHeader } from './ProfileStyles';

const ResetCustomizationSection = () => {
    const { t } = useTranslation(['profile', 'common']);
    const { setThemePrefs } = useTheme();
    const { mutateAsync: updateUserMetadata, isPending } =
        useUpdateUserMetadata({ networkMode: 'always' });
    // Without the user's Confirm Destructive Actions setting, it always asks.
    const confirmAction = useConfirmDestructiveAction('reset-customization');

    // One save for everything: ThemeSync alone would send only what differs on
    // this device, so a theme picked on another one would come back.
    const reset = async () => {
        try {
            await updateUserMetadata({
                updates: { ...CUSTOMIZATION_DEFAULTS, ...RESET_THEME_PREFS },
            });
        } catch {
            toast.error(t('common:errors.saveFailed'));
            return;
        }
        setThemePrefs(RESET_THEME_PREFS);
        toast.success(t('resetCustomization.success'));
    };

    // Not `disabled` while saving: the closing dialog returns focus to the
    // button, and a disabled one can't take it.
    const handleClick = () => {
        if (isPending) return;
        confirmAction({
            title: t('resetCustomization.dialogTitle'),
            dialogMessage: t('resetCustomization.dialogMessage'),
            confirmButtonText: t('resetCustomization.confirm'),
            onConfirm: () => void reset(),
        });
    };

    return (
        <ActionColumn>
            <ActionHeader>
                <SettingsBackupRestore />
                <Typography variant="h6" component="h2">
                    {t('resetCustomization.title')}
                </Typography>
            </ActionHeader>
            <Typography variant="body2" color="text.secondary">
                {t('resetCustomization.description')}
            </Typography>
            <Button
                variant="outlined"
                startIcon={<RestartAlt />}
                onClick={handleClick}
                sx={{ alignSelf: 'flex-start' }}
            >
                {t('resetCustomization.button')}
            </Button>
        </ActionColumn>
    );
};

export default ResetCustomizationSection;
