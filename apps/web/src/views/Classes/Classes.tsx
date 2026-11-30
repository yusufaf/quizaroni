import { Alert, Container, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { LoadingIndicator } from 'shared/components';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { useClasses, useTeacherStatus } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';

// Classrooms, still behind the instance's QZ_CLASSES flag. Classes arrive with
// #272; until then a teacher sees an empty list.
const Classes = () => {
    const { t } = useTranslation();
    const status = useTeacherStatus();
    const isTeacher =
        status.data?.enabled === true && status.data.status === 'approved';
    const classes = useClasses(isTeacher);
    useBrowserTitle(t('pageTitles.classes'));

    if (status.isPending) return <LoadingIndicator />;
    if (status.isError) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="error" role="alert">
                    {t('classes.loadFailed')}
                </Alert>
            </Container>
        );
    }
    if (!status.data.enabled) return <NotFound />;
    if (!isTeacher) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="info">{t('classes.teachersOnly')}</Alert>
            </Container>
        );
    }

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Stack spacing={2}>
                <Typography variant="h4" component="h1">
                    {t('classes.title')}
                </Typography>
                {classes.isPending && <LoadingIndicator />}
                {classes.isError && (
                    <Alert severity="error" role="alert">
                        {t('classes.loadFailed')}
                    </Alert>
                )}
                {classes.data?.length === 0 && (
                    <Typography>{t('classes.empty')}</Typography>
                )}
            </Stack>
        </Container>
    );
};

export default Classes;
