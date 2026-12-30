import {
    Alert,
    Button,
    Dialog,
    DialogContent,
    Stack,
    Typography,
} from '@mui/material/';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { Studyset } from 'shared/types';
import {
    PublishStudysetError,
    useShareStudyset,
    useUnshareStudyset,
} from 'state/api/studysetsAPI';
import LinkRow from './LinkRow';

type Props = {
    open: boolean;
    onClose: () => void;
    studyset: Studyset | undefined;
    // Omitted when publishing is unavailable, which hides the publish button.
    onOpenPublish?: () => void;
    // false when the server has publishing off (QZ_PUBLISH); undefined while
    // loading or unknown.
    publishEnabled?: boolean;
};

type ShareError = 'licenseConflict' | 'hidden' | 'generic';

const shareErrorOf = (error: unknown): ShareError => {
    const code =
        error instanceof PublishStudysetError
            ? error.errors[0]?.code
            : undefined;
    return code === 'licenseConflict' || code === 'hidden' ? code : 'generic';
};

const viewUrl = (ref: string | undefined) =>
    `${window.location.origin}/view/${ref}`;

const ShareDialog = ({
    open,
    onClose,
    studyset,
    onOpenPublish,
    publishEnabled,
}: Props) => {
    const { t } = useTranslation();
    const share = useShareStudyset();
    const unshare = useUnshareStudyset();
    const [error, setError] = useState<ShareError | null>(null);
    const linkRef = useRef<HTMLInputElement>(null);
    const createRef = useRef<HTMLButtonElement>(null);
    const moveFocus = useRef<'link' | 'create' | null>(null);

    const studysetUUID = studyset?.studysetUUID;
    const shareToken = studyset?.shareToken;
    // A stale cached publiclyViewable never shows a dead link once the server
    // says publishing is off.
    const isListed =
        !!studysetUUID && studyset?.metadata?.publiclyViewable === true;
    const isPending = share.isPending || unshare.isPending;

    useEffect(() => {
        if (open) setError(null);
        else moveFocus.current = null;
    }, [open]);

    // The button just used goes away with the change, so focus moves to what
    // took its place, once that can take it: a disabled button can't.
    useEffect(() => {
        if (isPending) return;
        const target =
            moveFocus.current === 'link' && shareToken
                ? linkRef.current
                : moveFocus.current === 'create' && !shareToken
                  ? createRef.current
                  : null;
        if (!target) return;
        moveFocus.current = null;
        target.focus();
    }, [shareToken, isPending]);

    const handleError = (cause: unknown) => {
        moveFocus.current = null;
        setError(shareErrorOf(cause));
    };

    const handleCreate = () => {
        if (!studysetUUID) return;
        setError(null);
        moveFocus.current = 'link';
        share.mutate({ studysetUUID }, { onError: handleError });
    };

    const handleTurnOff = () => {
        if (!studysetUUID) return;
        setError(null);
        moveFocus.current = 'create';
        unshare.mutate(
            { studysetUUID },
            {
                onSuccess: () =>
                    toast.success(t('dialogs.share.linkOff'), {
                        position: toast.POSITION.BOTTOM_LEFT,
                    }),
                onError: handleError,
            }
        );
    };

    const anyoneHeading = (
        <Typography variant="subtitle1" component="h3">
            {t('dialogs.share.anyoneTitle')}
        </Typography>
    );

    const linkPart = shareToken ? (
        <>
            {anyoneHeading}
            <LinkRow
                id="share-link-anyone"
                label={t('dialogs.share.anyoneLabel')}
                url={viewUrl(shareToken)}
                inputRef={linkRef}
            />
            <Typography variant="body2">
                {t(
                    isListed
                        ? 'dialogs.share.listedNote'
                        : 'dialogs.share.anyoneNote'
                )}
            </Typography>
            <Typography variant="body2" id="share-turn-off-note">
                {t('dialogs.share.turnOffNote')}
            </Typography>
            <Button
                color="error"
                onClick={handleTurnOff}
                disabled={isPending}
                aria-describedby="share-turn-off-note"
            >
                {t('dialogs.share.turnOff')}
            </Button>
        </>
    ) : (
        <>
            {isListed && anyoneHeading}
            <Typography variant={isListed ? 'body2' : 'body1'}>
                {t(
                    isListed
                        ? 'dialogs.share.listedNote'
                        : 'dialogs.share.intro'
                )}
            </Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {/* There's no set yet while it loads or after it failed to. */}
                {publishEnabled === true && studysetUUID && (
                    <Button
                        ref={createRef}
                        variant={isListed ? 'outlined' : 'contained'}
                        onClick={handleCreate}
                        disabled={isPending}
                    >
                        {t('dialogs.share.createLink')}
                    </Button>
                )}
                {!isListed && onOpenPublish && (
                    <Button
                        variant="outlined"
                        onClick={onOpenPublish}
                        disabled={isPending}
                    >
                        {t('publish.menuPublish')}
                    </Button>
                )}
            </Stack>
        </>
    );

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <StandardDialogTitle
                title={t('dialogs.share.title')}
                onClose={onClose}
            />
            <DialogContent>
                <Stack spacing={2} alignItems="flex-start" sx={{ pt: 1 }}>
                    {publishEnabled === false ? (
                        <Typography>
                            {t('dialogs.share.publishingOff')}
                        </Typography>
                    ) : (
                        <>
                            {isListed && (
                                <LinkRow
                                    id="share-link"
                                    label={t('dialogs.share.linkLabel')}
                                    url={viewUrl(studysetUUID)}
                                />
                            )}
                            {linkPart}
                            {error && (
                                <Alert
                                    severity="error"
                                    role="alert"
                                    sx={{ width: '100%' }}
                                >
                                    {t(`dialogs.share.errors.${error}`)}
                                </Alert>
                            )}
                        </>
                    )}
                </Stack>
            </DialogContent>
        </Dialog>
    );
};

export default ShareDialog;
