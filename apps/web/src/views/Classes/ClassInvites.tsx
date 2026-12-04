import { type FormEvent, useRef, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    MenuItem,
    Paper,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import { CLASS_INVITE_USES_MAX, type ClassRole } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { LoadingIndicator } from 'shared/components';
import { useCopyText } from 'shared/hooks/useCopyText';
import { isHttpStatus } from 'state/api/apiClient';
import {
    type ClassInvite,
    type ClassInviteRole,
    useClassInvites,
    useCreateClassInvite,
    useRevokeClassInvite,
} from 'state/api/classesAPI';

// 0 stands for "never" in the select.
const EXPIRY_CHOICES = [1, 7, 30, 0] as const;

// Mirrors the server: only the owner hands out or takes back co-teaching.
const canInvite = (viewer: ClassRole, role: ClassInviteRole) =>
    viewer === 'owner' || (viewer === 'co_teacher' && role === 'student');

const formatDate = (iso: string) => new Date(iso).toLocaleString();

type Props = { classId: string; viewerRole: ClassRole };

const CreatedLink = ({ link }: { link: string }) => {
    const { t } = useTranslation();
    const field = useRef<HTMLInputElement>(null);
    const copy = useCopyText({
        copied: t('classes.invites.linkCopied'),
        copyManually: t('classes.invite.copyLinkManually'),
    });
    return (
        <Alert
            severity="success"
            role="status"
            sx={{ '& .MuiAlert-message': { flexGrow: 1 } }}
        >
            <Stack spacing={1}>
                <span>{t('classes.invites.shownOnce')}</span>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                    <TextField
                        inputRef={field}
                        label={t('classes.invites.linkLabel')}
                        value={link}
                        size="small"
                        fullWidth
                        InputProps={{ readOnly: true }}
                    />
                    <Button
                        variant="outlined"
                        sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                        onClick={() => copy(link, field.current)}
                    >
                        {t('classes.invite.copyLink')}
                    </Button>
                </Stack>
            </Stack>
        </Alert>
    );
};

const InviteForm = ({ classId, viewerRole }: Props) => {
    const { t } = useTranslation();
    const create = useCreateClassInvite(classId);
    const [role, setRole] = useState<ClassInviteRole>('student');
    const [days, setDays] = useState<number>(7);
    const [maxUses, setMaxUses] = useState('');
    const [link, setLink] = useState<string | null>(null);

    const pickRole = (next: ClassInviteRole) => {
        setRole(next);
        setMaxUses(next === 'co_teacher' ? '1' : '');
    };

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault();
        const uses = maxUses.trim() === '' ? null : Number(maxUses);
        try {
            const { token } = await create.mutateAsync({
                role,
                expiresInDays: days === 0 ? null : days,
                maxUses: uses,
            });
            setLink(
                new URL(`/join/invite/${token}`, window.location.origin).href
            );
        } catch (error) {
            setLink(null);
            toast.error(
                isHttpStatus(error, 409)
                    ? t('classes.invites.tooMany')
                    : t('classes.invites.createFailed')
            );
        }
    };

    const usesValid =
        maxUses.trim() === '' ||
        (Number.isInteger(Number(maxUses)) &&
            Number(maxUses) >= 1 &&
            Number(maxUses) <= CLASS_INVITE_USES_MAX);

    return (
        <Box component="form" noValidate onSubmit={onSubmit}>
            <Stack spacing={2}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <TextField
                        id="class-invite-role"
                        select
                        label={t('classes.invites.role')}
                        value={role}
                        onChange={(e) =>
                            pickRole(e.target.value as ClassInviteRole)
                        }
                        sx={{ minWidth: 160 }}
                    >
                        <MenuItem value="student">
                            {t('classes.roles.student')}
                        </MenuItem>
                        {viewerRole === 'owner' && (
                            <MenuItem value="co_teacher">
                                {t('classes.roles.co_teacher')}
                            </MenuItem>
                        )}
                    </TextField>
                    <TextField
                        id="class-invite-days"
                        select
                        label={t('classes.invites.expiresIn')}
                        value={days}
                        onChange={(e) => setDays(Number(e.target.value))}
                        sx={{ minWidth: 140 }}
                    >
                        {EXPIRY_CHOICES.map((d) => (
                            <MenuItem key={d} value={d}>
                                {d === 0
                                    ? t('classes.invite.never')
                                    : t('classes.invite.days', { count: d })}
                            </MenuItem>
                        ))}
                    </TextField>
                    <TextField
                        id="class-invite-max-uses"
                        label={t('classes.invites.maxUses')}
                        helperText={t('classes.invites.maxUsesHint')}
                        type="number"
                        value={maxUses}
                        error={!usesValid}
                        onChange={(e) => setMaxUses(e.target.value)}
                        inputProps={{ min: 1, max: CLASS_INVITE_USES_MAX }}
                        sx={{ minWidth: 140 }}
                    />
                </Stack>
                <Box>
                    <Button
                        type="submit"
                        variant="contained"
                        disabled={create.isPending || !usesValid}
                    >
                        {t('classes.invites.create')}
                    </Button>
                </Box>
                {link && <CreatedLink link={link} />}
            </Stack>
        </Box>
    );
};

const InvitesTable = ({ classId, viewerRole }: Props) => {
    const { t } = useTranslation();
    const invites = useClassInvites(classId, true);
    const revoke = useRevokeClassInvite(classId);
    const [pending, setPending] = useState<ClassInvite | null>(null);

    if (invites.isPending) return <LoadingIndicator />;
    if (invites.isError) {
        return (
            <Alert severity="error" role="alert">
                {t('classes.invites.loadFailed')}
            </Alert>
        );
    }
    if (invites.data.length === 0) {
        return <Typography>{t('classes.invites.none')}</Typography>;
    }

    const confirm = () => {
        if (!pending) return;
        revoke.mutate(pending.id, {
            onError: () => toast.error(t('classes.invites.revokeFailed')),
            onSettled: () => setPending(null),
        });
    };

    return (
        <>
            <TableContainer component={Paper} variant="outlined">
                <Table size="small" aria-label={t('classes.invites.title')}>
                    <TableHead>
                        <TableRow>
                            <TableCell>{t('classes.invites.role')}</TableCell>
                            <TableCell>{t('classes.invites.uses')}</TableCell>
                            <TableCell>
                                {t('classes.invites.expires')}
                            </TableCell>
                            <TableCell>{t('classes.invites.status')}</TableCell>
                            <TableCell align="right">
                                {t('classes.invites.actions')}
                            </TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {invites.data.map((invite) => (
                            <TableRow key={invite.id}>
                                <TableCell>
                                    {t(`classes.roles.${invite.role}`)}
                                </TableCell>
                                <TableCell>
                                    {invite.maxUses === null
                                        ? invite.uses
                                        : `${invite.uses}/${invite.maxUses}`}
                                </TableCell>
                                <TableCell>
                                    {invite.expiresAt === null
                                        ? t('classes.invite.never')
                                        : formatDate(invite.expiresAt)}
                                </TableCell>
                                <TableCell>
                                    <Chip
                                        size="small"
                                        label={t(
                                            `classes.invites.statuses.${invite.status}`
                                        )}
                                        color={
                                            invite.status === 'active'
                                                ? 'success'
                                                : 'default'
                                        }
                                    />
                                </TableCell>
                                <TableCell align="right">
                                    {canInvite(viewerRole, invite.role) && (
                                        <Button
                                            size="small"
                                            color="error"
                                            onClick={() => setPending(invite)}
                                            aria-label={t(
                                                'classes.invites.revokeFor',
                                                {
                                                    role: t(
                                                        `classes.roles.${invite.role}`
                                                    ),
                                                    date: formatDate(
                                                        invite.createdAt
                                                    ),
                                                }
                                            )}
                                        >
                                            {t('classes.invites.revoke')}
                                        </Button>
                                    )}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </TableContainer>
            <Dialog
                open={pending !== null}
                onClose={() => setPending(null)}
                fullWidth
                maxWidth="xs"
            >
                <DialogTitle>{t('classes.invites.revokeTitle')}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t('classes.invites.revokeBody')}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setPending(null)}>
                        {t('buttons.cancel')}
                    </Button>
                    <Button
                        variant="contained"
                        color="error"
                        onClick={confirm}
                        disabled={revoke.isPending}
                    >
                        {t('classes.invites.revoke')}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};

// For the class's teachers: links that let one person, or a few, in, with
// their own role, expiry and use limit.
const ClassInvites = ({ classId, viewerRole }: Props) => {
    const { t } = useTranslation();
    return (
        <Paper
            variant="outlined"
            component="section"
            aria-labelledby="class-invites"
            sx={{ p: 3 }}
        >
            <Stack spacing={2}>
                <Typography variant="h5" component="h2" id="class-invites">
                    {t('classes.invites.title')}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                    {t('classes.invites.intro')}
                </Typography>
                <InviteForm classId={classId} viewerRole={viewerRole} />
                <InvitesTable classId={classId} viewerRole={viewerRole} />
            </Stack>
        </Paper>
    );
};

export default ClassInvites;
