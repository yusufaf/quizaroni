import { Alert, Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useDriveBackup } from 'state/api/driveBackupAPI';

// Backups run on their own, so nobody would open the settings to find out
// that they stopped.
const DriveBackupBanner = () => {
    const { t } = useTranslation();
    const { data } = useDriveBackup();
    if (!data?.enabled || !data.problem) return null;
    return (
        <Alert
            severity="warning"
            sx={{ mb: 2 }}
            action={
                <Button
                    component={Link}
                    to="/settings?tab=Account"
                    color="inherit"
                    size="small"
                >
                    {t('home.driveBackupFix')}
                </Button>
            }
        >
            {t('home.driveBackupStopped')}
        </Alert>
    );
};

export default DriveBackupBanner;
