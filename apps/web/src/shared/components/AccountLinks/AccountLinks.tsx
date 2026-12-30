import { Button, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { finishState } from 'shared/hooks/useFinishAfterSignIn';
import { useCanSignUp } from 'state/api/authProvidersAPI';

type Props = {
    /** The page to come back to. */
    from: string;
    /** Whether that page then finishes what they chose. */
    finish?: boolean;
    /** For a place whose main action is something else. */
    secondary?: boolean;
};

/** Sign up, where the server allows it, or log in, and come back. */
const AccountLinks = ({ from, finish = false, secondary = false }: Props) => {
    const { t } = useTranslation('common');
    const canSignUp = useCanSignUp();
    const state = finish ? finishState(from) : { from };
    return (
        <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{ justifyContent: 'center' }}
        >
            {canSignUp && (
                <Button
                    variant={secondary ? 'outlined' : 'contained'}
                    component={RouterLink}
                    to="/signUp"
                    state={state}
                >
                    {t('publicView.ctaButton')}
                </Button>
            )}
            <Button
                variant={canSignUp ? 'text' : 'outlined'}
                component={RouterLink}
                to="/login"
                state={state}
            >
                {t('nav.login')}
            </Button>
        </Stack>
    );
};

export default AccountLinks;
