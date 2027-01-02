import { useEffect, useState } from 'react';
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    Stack,
    TextField,
    Typography,
} from '@mui/material/';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import {
    hasLicenseConflict,
    setLicense,
    SUBJECT_IDS,
} from '@quizaroni/shared-types';
import type { PublishError, SubjectId } from '@quizaroni/shared-types';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { Studyset } from 'shared/types';
import { PUBLIC_PROFILE_SETTINGS } from 'shared/utilities/profilePaths';
import { useOwnPublicProfile } from 'state/api/publicProfileAPI';
import {
    PublishStudysetError,
    usePublishStudyset,
    useUnpublishStudyset,
} from 'state/api/studysetsAPI';
import { useGetUser } from 'state/api/usersAPI';

type Props = {
    open: boolean;
    onClose: () => void;
    studyset: Studyset;
};

const PublishDialog = ({ open, onClose, studyset }: Props) => {
    const { t } = useTranslation(['common', 'publicProfile', 'explore']);
    const publish = usePublishStudyset();
    const unpublish = useUnpublishStudyset();
    const { data: userResponse } = useGetUser();
    const { data: profile } = useOwnPublicProfile({ enabled: open });
    // Only for people who can have a profile and never had one on.
    const canInvite =
        profile !== undefined &&
        !profile.everEnabled &&
        (profile.availability === 'ok' ||
            profile.availability === 'needs_username');
    const [justPublished, setJustPublished] = useState(false);

    const isPublished = studyset.metadata?.publiclyViewable === true;
    const [subject, setSubject] = useState<SubjectId | ''>(
        studyset.subject ?? ''
    );
    const [errors, setErrors] = useState<PublishError[]>([]);
    const [genericError, setGenericError] = useState(false);

    useEffect(() => {
        if (open) {
            setSubject(studyset.subject ?? '');
            setErrors([]);
            setGenericError(false);
        }
    }, [open, studyset.subject]);

    // Apart from the one above, which also runs when publishing saves a subject.
    useEffect(() => {
        if (open) setJustPublished(false);
    }, [open]);

    const isPending = publish.isPending || unpublish.isPending;

    const clearErrors = () => {
        setErrors([]);
        setGenericError(false);
    };

    // The server is the only place the gate runs; show whatever codes it returns.
    const handleError = (error: unknown) => {
        if (error instanceof PublishStudysetError && error.errors.length > 0) {
            setErrors(error.errors);
        } else {
            setGenericError(true);
        }
    };

    const errorText = (error: PublishError) => {
        switch (error.code) {
            case 'notEnoughCards':
                return t('publish.errors.notEnoughCards', {
                    required: error.required,
                    actual: error.actual,
                });
            case 'tooManyPublished':
                return t('publish.errors.tooManyPublished', { max: error.max });
            default:
                return t(`publish.errors.${error.code}`);
        }
    };

    const handlePublish = () => {
        if (!subject) return;
        clearErrors();
        publish.mutate(
            { studysetUUID: studyset.studysetUUID, subject },
            {
                onSuccess: () => {
                    if (!isPublished && canInvite) {
                        setJustPublished(true);
                        return;
                    }
                    toast.success(t('publish.success'), {
                        position: toast.POSITION.BOTTOM_LEFT,
                    });
                    onClose();
                },
                onError: handleError,
            }
        );
    };

    const handleUnpublish = () => {
        clearErrors();
        unpublish.mutate(
            { studysetUUID: studyset.studysetUUID },
            {
                onSuccess: () => {
                    toast.success(
                        t(
                            studyset.shareToken
                                ? 'publish.unpublishSuccessLinkOn'
                                : 'publish.unpublishSuccess'
                        ),
                        { position: toast.POSITION.BOTTOM_LEFT }
                    );
                    onClose();
                },
                onError: handleError,
            }
        );
    };

    const license = setLicense(studyset.credits);
    const licenseConflict = hasLicenseConflict(studyset.credits);

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <StandardDialogTitle title={t('publish.title')} onClose={onClose} />
            <DialogContent>
                {/* Here before it has text, or it wouldn't be announced. */}
                <Typography role="status" sx={{ overflowWrap: 'anywhere' }}>
                    {justPublished &&
                        t('publicProfile:publish.published', {
                            title: studyset.title,
                        })}
                </Typography>
                {justPublished ? (
                    <Typography sx={{ mt: 2 }}>
                        {t('publicProfile:publish.invite')}
                    </Typography>
                ) : (
                    <Stack spacing={2} sx={{ pt: 1 }}>
                        {isPublished && (
                            <Typography>
                                {t('publish.publishedStatus')}
                            </Typography>
                        )}
                        <TextField
                            select
                            id="publish-subject"
                            label={t('publish.subjectLabel')}
                            value={subject}
                            onChange={(event) =>
                                setSubject(event.target.value as SubjectId | '')
                            }
                            SelectProps={{ native: true }}
                            // Otherwise the label overlaps the placeholder option.
                            InputLabelProps={{ shrink: true }}
                            fullWidth
                        >
                            <option value="">
                                {t('publish.subjectPlaceholder')}
                            </option>
                            {SUBJECT_IDS.map((id) => (
                                <option key={id} value={id}>
                                    {t(`subjects.${id}`)}
                                </option>
                            ))}
                        </TextField>
                        {userResponse?.user && (
                            <Typography sx={{ overflowWrap: 'anywhere' }}>
                                {t('publicProfile:publish.shownAs')}{' '}
                                <strong>
                                    {userResponse.user.username ??
                                        t('explore:community.anonymous')}
                                </strong>
                            </Typography>
                        )}
                        <Typography variant="body2">
                            {t('publish.disclosure')}
                        </Typography>
                        {licenseConflict ? (
                            <Alert severity="warning">
                                {t('publish.errors.licenseConflict')}
                            </Alert>
                        ) : (
                            license && (
                                <Typography variant="body2">
                                    {t('publish.licenseNote', { license })}
                                </Typography>
                            )
                        )}
                        {(errors.length > 0 || genericError) && (
                            <Alert severity="error">
                                {genericError ? (
                                    t('publish.errors.generic')
                                ) : (
                                    <ul
                                        style={{
                                            margin: 0,
                                            paddingLeft: '1.25rem',
                                        }}
                                    >
                                        {errors.map((error) => (
                                            <li key={error.code}>
                                                {errorText(error)}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </Alert>
                        )}
                    </Stack>
                )}
            </DialogContent>
            {justPublished ? (
                <DialogActions>
                    <Button autoFocus onClick={onClose}>
                        {t('buttons.close')}
                    </Button>
                    <Button
                        variant="contained"
                        component={RouterLink}
                        to={PUBLIC_PROFILE_SETTINGS}
                        onClick={onClose}
                    >
                        {t('publicProfile:publish.setUp')}
                    </Button>
                </DialogActions>
            ) : (
                <DialogActions>
                    <Button onClick={onClose}>{t('buttons.cancel')}</Button>
                    {isPublished && (
                        <Button
                            color="error"
                            onClick={handleUnpublish}
                            disabled={isPending}
                        >
                            {t('publish.unpublish')}
                        </Button>
                    )}
                    <Button
                        variant="contained"
                        onClick={handlePublish}
                        disabled={!subject || isPending || licenseConflict}
                    >
                        {t(isPublished ? 'publish.update' : 'publish.publish')}
                    </Button>
                </DialogActions>
            )}
        </Dialog>
    );
};

export default PublishDialog;
