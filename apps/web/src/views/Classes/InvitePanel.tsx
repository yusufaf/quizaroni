import { useRef, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    FormControlLabel,
    Menu,
    MenuItem,
    Paper,
    Stack,
    Switch,
    TextField,
    Typography,
} from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { useCopyText } from 'shared/hooks/useCopyText';
import {
    type ClassDetail,
    type JoinSettingsInput,
    useClassInvites,
    useJoinSettings,
    useRegenerateJoinCode,
} from 'state/api/classesAPI';
import { joinCodeInfo } from './joinCode';
import JoinQrDialog from './JoinQrDialog';

// null is "never expires".
const EXPIRY_CHOICES = [null, 1, 7, 30] as const;

type Props = { cls: ClassDetail };

// For the class's teachers: the code, link and QR code that let students in,
// and the controls that stop them.
const InvitePanel = ({ cls }: Props) => {
    const { t } = useTranslation();
    const { name } = cls;
    const { shown, joinUrl, expiresAt, expired, enabled, closed } =
        joinCodeInfo(cls);
    const settings = useJoinSettings(cls.id);
    const regenerate = useRegenerateJoinCode(cls.id);
    const [expiryMenu, setExpiryMenu] = useState<HTMLElement | null>(null);
    const [confirmingNewCode, setConfirmingNewCode] = useState(false);
    const [enlarged, setEnlarged] = useState(false);
    const [revokeLinks, setRevokeLinks] = useState(false);
    const invites = useClassInvites(cls.id, true);
    const liveStudentLinks =
        invites.data?.filter(
            (i) => i.role === 'student' && i.status === 'active'
        ).length ?? 0;
    const codeRef = useRef<HTMLParagraphElement>(null);
    const linkFieldRef = useRef<HTMLInputElement>(null);
    const copyCode = useCopyText({
        copied: t('classes.invite.codeCopied'),
        copyManually: t('classes.invite.copyCodeManually'),
    });
    const copyLink = useCopyText({
        copied: t('classes.invite.linkCopied'),
        copyManually: t('classes.invite.copyLinkManually'),
    });
    // Each answer replaces the cached class, so one change at a time keeps an
    // older answer from landing last with a stale code.
    const busy = settings.isPending || regenerate.isPending;

    const change = (input: JoinSettingsInput) => {
        if (busy) return;
        settings.mutate(input, {
            onError: () => toast.error(t('classes.invite.settingsFailed')),
        });
    };

    // Unticked each time: New code is also for a leaked code, and a revoked
    // link can't be brought back. The refetch catches links made elsewhere
    // since the list was loaded.
    const openNewCode = () => {
        setRevokeLinks(false);
        setConfirmingNewCode(true);
        void invites.refetch();
    };

    const newCode = () => {
        if (busy) return;
        const revokeStudentInvites = liveStudentLinks > 0 && revokeLinks;
        regenerate.mutate(
            { revokeStudentInvites },
            {
                onError: () => toast.error(t('classes.invite.newCodeFailed')),
                onSettled: () => setConfirmingNewCode(false),
            }
        );
    };

    const expiryText = () => {
        if (expiresAt === null) return t('classes.invite.neverExpires');
        if (expired) return t('classes.invite.expired');
        return t('classes.invite.expiresOn', {
            date: expiresAt.toLocaleString(),
        });
    };

    return (
        <Paper
            variant="outlined"
            component="section"
            aria-labelledby="class-invite"
            sx={{ p: 3 }}
        >
            <Stack spacing={2}>
                <Typography variant="h5" component="h2" id="class-invite">
                    {t('classes.invite.title')}
                </Typography>
                <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={3}
                    alignItems={{ sm: 'center' }}
                >
                    <Stack spacing={2} sx={{ flex: 1, minWidth: 0 }}>
                        <Box>
                            <Typography variant="body2" color="text.secondary">
                                {t('classes.invite.codeLabel')}
                            </Typography>
                            <Typography
                                ref={codeRef}
                                component="p"
                                sx={{
                                    fontFamily: 'monospace',
                                    fontSize: '2.5rem',
                                    fontWeight: 700,
                                    letterSpacing: '0.1em',
                                }}
                            >
                                {shown}
                            </Typography>
                            <Button
                                variant="outlined"
                                onClick={() => copyCode(shown, codeRef.current)}
                                aria-label={t('classes.invite.copyCodeLabel')}
                            >
                                {t('classes.invite.copyCode')}
                            </Button>
                        </Box>
                        <Stack
                            direction={{ xs: 'column', sm: 'row' }}
                            spacing={1}
                        >
                            <TextField
                                inputRef={linkFieldRef}
                                label={t('classes.invite.linkLabel')}
                                value={joinUrl}
                                size="small"
                                fullWidth
                                InputProps={{ readOnly: true }}
                            />
                            <Button
                                variant="outlined"
                                sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                                onClick={() =>
                                    copyLink(joinUrl, linkFieldRef.current)
                                }
                            >
                                {t('classes.invite.copyLink')}
                            </Button>
                        </Stack>
                    </Stack>
                    <Stack spacing={1} alignItems="center">
                        {/* Dark on white, so it scans in dark mode too. */}
                        <Box sx={{ bgcolor: '#FFFFFF', p: 1, lineHeight: 0 }}>
                            <QRCodeSVG
                                value={joinUrl}
                                size={192}
                                marginSize={4}
                                level="M"
                                bgColor="#FFFFFF"
                                fgColor="#000000"
                                title={t('classes.invite.qrAlt', { name })}
                            />
                        </Box>
                        <Typography variant="body2" color="text.secondary">
                            {t('classes.invite.qrCaption')}
                        </Typography>
                        <Button
                            variant="outlined"
                            aria-haspopup="dialog"
                            onClick={() => setEnlarged(true)}
                        >
                            {t('classes.invite.large.open')}
                        </Button>
                    </Stack>
                </Stack>
                {closed && (
                    <Alert severity="info">
                        {t('classes.invite.codeClosed')}
                    </Alert>
                )}
                <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={2}
                    alignItems={{ sm: 'center' }}
                    flexWrap="wrap"
                    useFlexGap
                >
                    <FormControlLabel
                        control={
                            <Switch
                                checked={enabled}
                                disabled={busy}
                                onChange={(e) =>
                                    change({ enabled: e.target.checked })
                                }
                            />
                        }
                        label={t('classes.invite.codeEnabled')}
                    />
                    <Stack direction="row" spacing={1} alignItems="center">
                        <Typography variant="body2" color="text.secondary">
                            {expiryText()}
                        </Typography>
                        <Button
                            size="small"
                            aria-haspopup="menu"
                            disabled={busy}
                            onClick={(e) => setExpiryMenu(e.currentTarget)}
                        >
                            {t('classes.invite.changeExpiry')}
                        </Button>
                    </Stack>
                    <Button
                        variant="outlined"
                        disabled={busy}
                        onClick={openNewCode}
                    >
                        {t('classes.invite.newCode')}
                    </Button>
                </Stack>
            </Stack>
            {enlarged && (
                <JoinQrDialog cls={cls} onClose={() => setEnlarged(false)} />
            )}
            {/* An action menu, not a select: a stored expiry like "5 days
                left" matches no choice, and re-picking a choice re-arms it. */}
            <Menu
                anchorEl={expiryMenu}
                open={expiryMenu !== null}
                onClose={() => setExpiryMenu(null)}
            >
                {EXPIRY_CHOICES.map((days) => (
                    <MenuItem
                        key={days ?? 'never'}
                        onClick={() => {
                            setExpiryMenu(null);
                            change({ expiresInDays: days });
                        }}
                    >
                        {days === null
                            ? t('classes.invite.never')
                            : t('classes.invite.days', { count: days })}
                    </MenuItem>
                ))}
            </Menu>
            <Dialog
                open={confirmingNewCode}
                onClose={() => setConfirmingNewCode(false)}
                fullWidth
                maxWidth="xs"
            >
                <DialogTitle>{t('classes.invite.newCodeTitle')}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t('classes.invite.newCodeBody')}
                    </DialogContentText>
                    {liveStudentLinks > 0 && (
                        <Stack spacing={1} sx={{ mt: 2 }}>
                            <FormControlLabel
                                control={
                                    <Checkbox
                                        checked={revokeLinks}
                                        disabled={busy}
                                        onChange={(e) =>
                                            setRevokeLinks(e.target.checked)
                                        }
                                    />
                                }
                                label={t(
                                    'classes.invite.revokeStudentInvites',
                                    {
                                        count: liveStudentLinks,
                                    }
                                )}
                            />
                            <Typography variant="body2" color="text.secondary">
                                {t('classes.invite.revokeStudentInvitesHint')}
                            </Typography>
                        </Stack>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmingNewCode(false)}>
                        {t('buttons.cancel')}
                    </Button>
                    <Button
                        variant="contained"
                        onClick={newCode}
                        disabled={busy}
                    >
                        {t('classes.invite.newCode')}
                    </Button>
                </DialogActions>
            </Dialog>
        </Paper>
    );
};

export default InvitePanel;
