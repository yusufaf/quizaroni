import { useState } from 'react';
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    IconButton,
    List,
    ListItem,
    ListItemText,
    Menu,
    MenuItem,
    Stack,
    Typography,
} from '@mui/material';
import { MoreVert } from '@mui/icons-material';
import type { ClassRole } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { LoadingIndicator } from 'shared/components';
import { isHttpStatus } from 'state/api/apiClient';
import {
    type ClassMember,
    useClassMembers,
    useRemoveMember,
    useSetMemberRole,
    useTransferClass,
} from 'state/api/classesAPI';

type Action = 'remove' | 'demote' | 'promote' | 'transfer';

// What the viewer may do to this member. Mirrors the server's rules; the
// server still checks every action.
const actionsFor = (viewer: ClassRole, target: ClassRole): Action[] => {
    if (viewer === 'owner') {
        if (target === 'student') return ['promote', 'remove'];
        if (target === 'co_teacher') return ['demote', 'transfer', 'remove'];
        return [];
    }
    if (viewer === 'co_teacher' && target === 'student') return ['remove'];
    return [];
};

const MENU_LABEL = {
    promote: 'classes.people.makeCoTeacher',
    demote: 'classes.people.makeStudent',
    transfer: 'classes.people.makeOwner',
    remove: 'classes.people.remove',
} as const satisfies Record<Action, string>;

type Props = {
    classId: string;
    viewerRole: ClassRole;
    viewerId: string | null;
};

const People = ({ classId, viewerRole, viewerId }: Props) => {
    const { t } = useTranslation();
    const members = useClassMembers(classId, true);
    const removeMember = useRemoveMember(classId);
    const setRole = useSetMemberRole(classId);
    const transfer = useTransferClass(classId);
    const [menu, setMenu] = useState<{
        anchor: HTMLElement;
        member: ClassMember;
    } | null>(null);
    // Separate from `menu` so the items stay rendered while the menu fades
    // out.
    const [menuOpen, setMenuOpen] = useState(false);
    const [pending, setPending] = useState<{
        action: Action;
        member: ClassMember;
    } | null>(null);

    if (members.isPending) return <LoadingIndicator />;
    if (members.isError) {
        return (
            <Alert severity="error" role="alert">
                {t('classes.people.loadFailed')}
            </Alert>
        );
    }

    const isBusy =
        removeMember.isPending || setRole.isPending || transfer.isPending;

    const confirm = () => {
        if (!pending) return;
        const { action, member } = pending;
        const handlers = {
            onError: (error: unknown) =>
                toast.error(
                    action === 'promote' && isHttpStatus(error, 409)
                        ? t('classes.people.notTeacher')
                        : t('classes.people.actionFailed')
                ),
            onSettled: () => setPending(null),
        };
        if (action === 'remove') removeMember.mutate(member.userId, handlers);
        else if (action === 'transfer')
            transfer.mutate(member.userId, handlers);
        else {
            setRole.mutate(
                {
                    userId: member.userId,
                    role: action === 'promote' ? 'co_teacher' : 'student',
                },
                handlers
            );
        }
    };

    const dialogBody = () => {
        if (!pending) return '';
        const base = t(`classes.people.confirm.${pending.action}.body`);
        const unshares =
            pending.member.role === 'co_teacher' &&
            (pending.action === 'remove' || pending.action === 'demote');
        return unshares ? `${base} ${t('classes.people.setsUnshared')}` : base;
    };

    return (
        <Stack spacing={1}>
            <Typography>
                {t('classes.peopleCount', { count: members.data.length })}
            </Typography>
            <List>
                {members.data.map((m) => {
                    const actions =
                        m.userId === viewerId
                            ? []
                            : actionsFor(viewerRole, m.role);
                    return (
                        <ListItem
                            key={m.userId}
                            disableGutters
                            secondaryAction={
                                actions.length > 0 && (
                                    <IconButton
                                        edge="end"
                                        aria-label={t(
                                            'classes.people.actionsLabel',
                                            { name: m.name }
                                        )}
                                        aria-haspopup="menu"
                                        onClick={(e) => {
                                            setMenu({
                                                anchor: e.currentTarget,
                                                member: m,
                                            });
                                            setMenuOpen(true);
                                        }}
                                    >
                                        <MoreVert />
                                    </IconButton>
                                )
                            }
                        >
                            {/* The server sends emails only to the class's
                                teachers; show whatever it sent. */}
                            <ListItemText
                                primary={m.name}
                                secondary={
                                    m.email
                                        ? `${t(`classes.roles.${m.role}`)} · ${m.email}`
                                        : t(`classes.roles.${m.role}`)
                                }
                            />
                        </ListItem>
                    );
                })}
            </List>
            <Menu
                anchorEl={menu?.anchor ?? null}
                open={menuOpen}
                onClose={() => setMenuOpen(false)}
            >
                {menu &&
                    actionsFor(viewerRole, menu.member.role).map((action) => (
                        <MenuItem
                            key={action}
                            onClick={() => {
                                setPending({ action, member: menu.member });
                                setMenuOpen(false);
                            }}
                        >
                            {t(MENU_LABEL[action])}
                        </MenuItem>
                    ))}
            </Menu>
            <Dialog
                open={pending !== null}
                onClose={() => setPending(null)}
                fullWidth
                maxWidth="xs"
            >
                {pending && (
                    <>
                        <DialogTitle>
                            {t(
                                `classes.people.confirm.${pending.action}.title`,
                                {
                                    name: pending.member.name,
                                }
                            )}
                        </DialogTitle>
                        <DialogContent>
                            <DialogContentText>
                                {dialogBody()}
                            </DialogContentText>
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={() => setPending(null)}>
                                {t('buttons.cancel')}
                            </Button>
                            <Button
                                variant="contained"
                                color={
                                    pending.action === 'remove'
                                        ? 'error'
                                        : 'primary'
                                }
                                onClick={confirm}
                                disabled={isBusy}
                            >
                                {t(
                                    `classes.people.confirm.${pending.action}.action`
                                )}
                            </Button>
                        </DialogActions>
                    </>
                )}
            </Dialog>
        </Stack>
    );
};

export default People;
