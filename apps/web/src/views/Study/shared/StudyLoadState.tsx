import { Box, Button, LinearProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { StudyableSetFailure } from 'state/local/hooks/useClassStudyset';
import { BasePage } from 'styles/AppStyles';

export const StudyLoading = () => {
    const { t } = useTranslation('study');
    return (
        <BasePage>
            <LinearProgress aria-label={t('loading')} />
        </BasePage>
    );
};

// noStarred / noCategory: the set has cards, but none in the chosen subset
// (#424). noAttempts: the assignment's attempts are used up (#280).
export type StudyUnavailableReason =
    | StudyableSetFailure
    | 'empty'
    | 'noStarred'
    | 'noCategory'
    | 'noAttempts';

type StudyUnavailableProps = {
    reason: StudyUnavailableReason;
    studysetId: string;
};

// A missing set's page would only say the same, so that one links home, as
// does a used-up assignment, back to the Due list.
export const StudyUnavailable = ({
    reason,
    studysetId,
}: StudyUnavailableProps) => {
    const { t } = useTranslation('study');
    const action =
        reason === 'notFound' || reason === 'noAttempts'
            ? { to: '/', label: t('unavailable.home') }
            : { to: `/view/${studysetId}`, label: t('results.backToSet') };

    return (
        <BasePage>
            <Box
                sx={{
                    maxWidth: '32rem',
                    marginX: 'auto',
                    paddingX: 2,
                    paddingY: 8,
                    textAlign: 'center',
                }}
            >
                <Typography component="h1" variant="h5" gutterBottom>
                    {t(`unavailable.${reason}.title`)}
                </Typography>
                <Typography color="text.secondary" sx={{ marginBottom: 3 }}>
                    {t(`unavailable.${reason}.body`)}
                </Typography>
                <Button variant="contained" component={Link} to={action.to}>
                    {action.label}
                </Button>
            </Box>
        </BasePage>
    );
};
