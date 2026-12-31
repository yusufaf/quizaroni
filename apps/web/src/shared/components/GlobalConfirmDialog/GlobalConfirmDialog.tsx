import {
    Button,
    Dialog,
    DialogContentText,
    DialogContent,
} from '@mui/material/';
import { useGlobalStore } from 'state/stores/global';
import {
    STUDYSET_CONFIRM_DIALOGS,
    INITIAL_CONFIRM_DIALOG_PROPS,
} from 'shared/constants';
import {
    assignedStudysetsIn,
    useDeleteStudyset,
    useDuplicateStudyset,
    useBatchDeleteStudysets,
    useBatchDuplicateStudysets,
} from 'state/api/studysetsAPI';
import useCustomMutation from 'shared/hooks/useCustomMutation';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import { cardProgressRepository } from 'state/local/repositories';
import {
    useStudySessionStore,
    whenProgressSaved,
} from 'state/stores/studySession';
import { toast } from 'react-toastify';
import { StyledDialogActions } from 'styles/AppStyles';
import { useLocation, useNavigate } from 'react-router-dom';

import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { useTranslation } from 'react-i18next';

const classNames = ({ classes }: { classes: { name: string }[] }) =>
    classes.map(({ name }) => name).join(', ');

type Props = {};
const ConfirmDialog = (props: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const { confirmDialogProps: dialogProps, setConfirmDialogProps } =
        useGlobalStore();

    const {
        mutate: deleteStudySet,
        isLoading: isDeletingStudySet,
        isSuccess: isDeleteStudySetSuccess,
        isError: isDeleteStudySetError,
    } = useCustomMutation({
        mutation: useDeleteStudyset,
        successMessage: t('dialogs.deleteSet.success'),
        errorMessage: (error) => {
            const set = assignedStudysetsIn(error)?.[0];
            if (!set) return t('dialogs.deleteSet.error');
            return t('classes.deleteBlocked.single', {
                title: set.title,
                classes: classNames(set),
            });
        },
    });

    const {
        mutate: batchDeleteStudysets,
        isLoading: isBatchDeletingStudysets,
        isSuccess: isBatchDeletingStudysetsSuccess,
        isError: isBatchDeletingStudysetsError,
    } = useCustomMutation({
        mutation: useBatchDeleteStudysets,
        successMessage: t('dialogs.deleteMultiple.success'),
        errorMessage: (error) => {
            const sets = assignedStudysetsIn(error);
            if (!sets) return t('dialogs.deleteMultiple.error');
            return t('classes.deleteBlocked.multiple', {
                titles: sets
                    .map((set) => `${set.title} (${classNames(set)})`)
                    .join(', '),
            });
        },
    });

    const duplicateError = (error: unknown, fallback: string) => {
        const limit = accountLimitMessage(error);
        return limit ? t(limit) : fallback;
    };

    const {
        mutate: duplicateStudySet,
        isLoading: isDuplicatingStudySet,
        isSuccess: isDuplicateStudySetSuccess,
        isError: isDuplicateStudySetError,
    } = useCustomMutation({
        mutation: useDuplicateStudyset,
        successMessage: t('dialogs.duplicateSet.success'),
        errorMessage: (error) => duplicateError(error, t('dialogs.duplicateSet.error')),
    });

    const {
        mutate: batchDuplicateStudysets,
        isLoading: isBatchDuplicatingStudySets,
        isSuccess: isBatchDuplicatingStudySetsSuccess,
        isError: isBatchDuplicatingStudySetsError,
    } = useCustomMutation({
        mutation: useBatchDuplicateStudysets,
        successMessage: t('dialogs.duplicateMultiple.success'),
        errorMessage: (error) => duplicateError(error, t('dialogs.duplicateMultiple.error')),
    });

    const isTableMultiAction = [
        STUDYSET_CONFIRM_DIALOGS.DELETE_MULTIPLE,
        STUDYSET_CONFIRM_DIALOGS.DUPLICATE_MULTIPLE,
    ].includes(dialogProps.type);

    // Waits for grades still being written, so a late one can't bring a
    // row back after the reset (#430). An unfinished session for the set is
    // ended too, so Study doesn't resume it with the old answers.
    const resetProgress = async (studysetUUID: string) => {
        try {
            await whenProgressSaved();
            await cardProgressRepository.deleteForStudyset(studysetUUID);
            const { activeSession, resetSession } =
                useStudySessionStore.getState();
            if (activeSession?.studysetUUID === studysetUUID) resetSession();
            toast.success(t('viewStudySet.resetProgress.success'), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
        } catch (error) {
            console.error('Could not reset study progress', error);
            toast.error(t('viewStudySet.resetProgress.error'), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
        }
    };

    const onClose = () => {
        setConfirmDialogProps({ ...INITIAL_CONFIRM_DIALOG_PROPS });
    };

    const handleConfirm = async () => {
        switch (dialogProps.type) {
            case STUDYSET_CONFIRM_DIALOGS.DELETE:
                deleteStudySet({ ...dialogProps.props });
                // On Home already: going there again would close the open folder.
                if (pathname !== '/') navigate('/');
                break;
            case STUDYSET_CONFIRM_DIALOGS.DELETE_MULTIPLE: {
                const { studysetUUIDs = [] } = { ...dialogProps.props };
                batchDeleteStudysets({ studysetUUIDs });
                break;
            }
            case STUDYSET_CONFIRM_DIALOGS.DUPLICATE:
                duplicateStudySet({ ...dialogProps.props });
                break;
            case STUDYSET_CONFIRM_DIALOGS.DUPLICATE_MULTIPLE: {
                const { studysetUUIDs: duplicateUUIDs = [] } = {
                    ...dialogProps.props,
                };
                batchDuplicateStudysets({ studysetUUIDs: duplicateUUIDs });
                break;
            }
            case STUDYSET_CONFIRM_DIALOGS.RESET_PROGRESS: {
                const { studysetUUID } = { ...dialogProps.props };
                if (studysetUUID) void resetProgress(studysetUUID);
                break;
            }
            default:
                dialogProps.onConfirm?.();
        }
        onClose();
    };

    return (
        <Dialog
            open={dialogProps?.open}
            onClose={onClose}
            fullWidth
            aria-describedby="confirm-dialog-message"
        >
            <StandardDialogTitle title={dialogProps?.title} onClose={onClose} />
            <DialogContent
                id="confirm-dialog-message"
                sx={{
                    paddingBottom: 0,
                }}
            >
                <DialogContentText>
                    {dialogProps?.dialogMessage}
                </DialogContentText>
                {isTableMultiAction && (
                    <DialogContentText>
                        <ul>
                            {dialogProps?.props?.messages?.map(
                                (message: string, index: number) => {
                                    return (
                                        <li key={`${index}-${message}`}>{message}</li>
                                    );
                                }
                            )}
                        </ul>
                    </DialogContentText>
                )}
            </DialogContent>
            <StyledDialogActions>
                <Button onClick={onClose}>
                    {dialogProps?.cancelButtonText || t('buttons.cancel')}
                </Button>
                <Button
                    variant="contained"
                    color={dialogProps?.destructive ? 'error' : 'primary'}
                    onClick={handleConfirm}
                >
                    {dialogProps?.confirmButtonText || t('buttons.confirm')}
                </Button>
            </StyledDialogActions>
        </Dialog>
    );
};

export default ConfirmDialog;
