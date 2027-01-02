import { Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useSession } from 'shared/auth/session/SessionProvider';
import { useTeacherStatus } from 'state/api/teacherAPI';
import { teacherHintKind } from './teacherHintKind';

// Quieter than the join form, since most people here are students.
const TeacherHint = () => {
    const { t } = useTranslation();
    const { user } = useSession();
    const { data } = useTeacherStatus();
    const kind = teacherHintKind(data, user?.role === 'admin');
    if (kind === null) return null;
    return (
        <Typography variant="body2" color="text.secondary">
            {kind === 'pending' ? (
                t('classes.teacherHint.pending')
            ) : (
                <>
                    {t('classes.teacherHint.question')}{' '}
                    <Link component={RouterLink} to="/settings?tab=Account">
                        {kind === 'turnOn'
                            ? t('classes.teacherHint.turnOn')
                            : t('classes.teacherHint.ask')}
                    </Link>
                </>
            )}
        </Typography>
    );
};

export default TeacherHint;
