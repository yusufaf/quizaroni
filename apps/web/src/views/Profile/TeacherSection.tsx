import { School } from '@mui/icons-material';
import { Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { useSession } from 'shared/auth/session/SessionProvider';
import { useRequestTeacher, useTeacherStatus } from 'state/api/teacherAPI';
import {
    ActionHeader,
    ActionSection,
    ActionSubmitButton,
} from './ProfileStyles';

// Hidden until the instance turns classrooms on. Under admin approval, an
// admin's own request is approved at once, so they get the direct wording.
const TeacherSection = () => {
    const { t } = useTranslation('profile');
    const { user } = useSession();
    const { data } = useTeacherStatus();
    const { mutateAsync: requestTeacher, isPending } = useRequestTeacher();

    if (!data?.enabled) return null;

    const instant = data.policy === 'self_declared' || user?.role === 'admin';

    const handleRequest = async () => {
        try {
            const { status } = await requestTeacher();
            toast.success(
                t(
                    status === 'approved'
                        ? 'teacher.turnedOn'
                        : 'teacher.requestSent'
                )
            );
        } catch {
            toast.error(t('teacher.requestFailed'));
        }
    };

    return (
        <ActionSection>
            <ActionHeader>
                <School />
                <Typography variant="h6" component="h2">
                    {t('teacher.title')}
                </Typography>
            </ActionHeader>
            {data.status === 'approved' && (
                <Typography>{t('teacher.approved')}</Typography>
            )}
            {data.status === 'pending' && (
                <Typography>{t('teacher.pending')}</Typography>
            )}
            {data.status === 'none' && (
                <>
                    <Typography>
                        {t(
                            instant
                                ? 'teacher.introInstant'
                                : 'teacher.introAsk'
                        )}
                    </Typography>
                    <ActionSubmitButton
                        variant="outlined"
                        onClick={() => handleRequest()}
                        disabled={isPending}
                        fullWidth
                    >
                        {t(instant ? 'teacher.turnOn' : 'teacher.ask')}
                    </ActionSubmitButton>
                </>
            )}
        </ActionSection>
    );
};

export default TeacherSection;
