import { useState } from 'react';
import {
    Alert,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    FormControlLabel,
    FormHelperText,
    Stack,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { type AdminUser, errorCodeOf, useBanUser } from 'state/api/adminAPI';
import { ownerLabel } from './ownerLabel';

const NAMESPACES = ['admin', 'common'] as const;

type Props = {
    open: boolean;
    user: AdminUser;
    onClose: () => void;
    onBanned: (label: string) => void;
    onExited: () => void;
};

const BanUserDialog = ({ open, user, onClose, onBanned, onExited }: Props) => {
    const { t } = useTranslation(NAMESPACES);
    const ban = useBanUser();
    const [hideSets, setHideSets] = useState(true);
    const label = ownerLabel(user);

    const close = () => {
        if (!ban.isPending) onClose();
    };
    const confirm = () =>
        ban.mutate(
            { userId: user.id, hideSets },
            { onSuccess: () => onBanned(label) }
        );

    return (
        <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="xs"
            aria-labelledby="admin-ban-user-title"
            TransitionProps={{ onExited }}
        >
            <DialogTitle
                id="admin-ban-user-title"
                sx={{ overflowWrap: 'anywhere' }}
            >
                {t('users.banDialog.title', { target: label })}
            </DialogTitle>
            <DialogContent>
                <Stack spacing={2}>
                    <DialogContentText>
                        {t('users.banDialog.body')}
                    </DialogContentText>
                    {/* Even at zero: they may have published since the list
                        loaded. */}
                    <div>
                        <FormControlLabel
                            control={
                                <Checkbox
                                    checked={hideSets}
                                    disabled={ban.isPending}
                                    onChange={(e) =>
                                        setHideSets(e.target.checked)
                                    }
                                    inputProps={{
                                        'aria-describedby':
                                            'admin-ban-hide-sets',
                                    }}
                                />
                            }
                            label={
                                user.listedSets > 0
                                    ? t('users.banDialog.hideSets', {
                                          total: user.listedSets,
                                      })
                                    : t('users.banDialog.hideAnySets')
                            }
                        />
                        <FormHelperText id="admin-ban-hide-sets">
                            {t('users.banDialog.hideSetsHelp')}
                        </FormHelperText>
                    </div>
                    {ban.isError && (
                        <Alert severity="error" role="alert">
                            {errorCodeOf(ban.error) === 'ADMIN_ACCOUNT'
                                ? t('users.dialog.errors.adminAccount')
                                : t('users.banDialog.failed')}
                        </Alert>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={close} disabled={ban.isPending}>
                    {t('common:buttons.cancel')}
                </Button>
                <Button
                    variant="contained"
                    disabled={ban.isPending}
                    onClick={confirm}
                >
                    {t('users.ban')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default BanUserDialog;
