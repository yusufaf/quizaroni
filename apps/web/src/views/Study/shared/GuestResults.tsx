import { Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import AccountLinks from 'shared/components/AccountLinks/AccountLinks';
import { useCanSignUp } from 'state/api/authProvidersAPI';

/** Tells a guest their session wasn't saved, and how to save the next one. */
const GuestResults = ({ studysetUUID }: { studysetUUID: string }) => {
    const { t } = useTranslation('study');
    const canSignUp = useCanSignUp();
    return (
        <Stack spacing={1}>
            <Typography textAlign="center">
                {t('results.guestNotSaved')}
                {canSignUp && ` ${t('results.guestAccountHint')}`}
            </Typography>
            <AccountLinks from={`/view/${studysetUUID}`} secondary />
        </Stack>
    );
};

export default GuestResults;
