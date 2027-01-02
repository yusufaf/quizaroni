import {
    Alert,
    Box,
    Button,
    Chip,
    IconButton,
    InputAdornment,
    Paper,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import { CloseRounded, Search as SearchIcon } from '@mui/icons-material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { EXPLORE_QUERY_MAX_CHARS } from '@quizaroni/shared-types';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';
import {
    type AdminUser,
    errorCodeOf,
    useAdminUsers,
    useAllowProfile,
    useRemoveUsername,
    useUnbanUser,
} from 'state/api/adminAPI';
import { activeQuery, SEARCH_DEBOUNCE_MS } from 'views/Explore/searchQuery';
import BanUserDialog from './BanUserDialog';
import DeleteUserDialog from './DeleteUserDialog';
import { ownerLabel } from './ownerLabel';
import RemoveUsernameDialog from './RemoveUsernameDialog';
import { type RemovableUsername, removableUsername } from './removableUsername';

const NAMESPACES = ['admin', 'common', 'explore'] as const;
const DELETE_PARAM = 'deleteUser';

type ItemProps = {
    user: AdminUser;
    onBan: (button: HTMLElement) => void;
    onDelete: (button: HTMLElement) => void;
    onRemoveUsername: (target: RemovableUsername, button: HTMLElement) => void;
};

const UserItem = ({ user, onBan, onDelete, onRemoveUsername }: ItemProps) => {
    const { t } = useTranslation(NAMESPACES);
    const { name, username, email, methods, studysets, listedSets } = user;
    const isAdmin = user.role === 'admin';
    const isBanned = user.bannedAt !== null;
    const label = ownerLabel(user);
    // Taking a profile down closes its reports, so an offensive name has to be
    // removable from here afterwards.
    const removable =
        user.profileTakenDown && !isAdmin ? removableUsername(user) : null;
    // One per row, so unbanning several at once reports on each.
    const unban = useUnbanUser();

    // mutateAsync: a search can unmount the row before the answer arrives.
    const onUnban = async () => {
        try {
            await unban.mutateAsync(user.id);
            toast.success(t('users.unbannedDone', { target: label }));
        } catch {
            toast.error(t('users.unbanFailed'));
        }
    };

    const allowProfile = useAllowProfile();
    const headingRef = useRef<HTMLHeadingElement>(null);
    const onAllowProfile = async () => {
        try {
            await allowProfile.mutateAsync(user.id);
            // The button goes once the list reloads.
            headingRef.current?.focus();
            toast.success(t('users.allowProfileDone', { target: label }));
        } catch {
            toast.error(t('users.allowProfileFailed'));
        }
    };

    const details = [
        email,
        t('users.joined', {
            date: new Date(user.joinedAt).toLocaleDateString(),
        }),
        ...methods.map((method) => t(`users.methods.${method}`)),
        t('users.sets', { count: studysets }),
        ...(listedSets > 0
            ? [t('users.publicSets', { total: listedSets })]
            : []),
    ].filter(Boolean);

    return (
        <Paper variant="outlined" sx={{ p: 2 }} component="li">
            <Stack spacing={1}>
                <Stack
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    flexWrap="wrap"
                    useFlexGap
                >
                    <Typography
                        variant="subtitle1"
                        component="h3"
                        ref={headingRef}
                        tabIndex={-1}
                        sx={{ overflowWrap: 'anywhere', outline: 'none' }}
                    >
                        {username ? `${name} (@${username})` : name}
                    </Typography>
                    {isAdmin && <Chip size="small" label={t('users.admin')} />}
                    {isBanned && (
                        <Chip size="small" label={t('users.banned')} />
                    )}
                    {user.profileTakenDown && (
                        <Chip
                            size="small"
                            label={t('users.profileTakenDown')}
                        />
                    )}
                </Stack>
                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ overflowWrap: 'anywhere' }}
                >
                    {details.join(' · ')}
                </Typography>
                <Stack
                    direction="row"
                    spacing={1}
                    flexWrap="wrap"
                    useFlexGap
                    sx={{ '&:empty': { display: 'none' } }}
                >
                    {!isAdmin && (
                        <>
                            {/* One button for both, so it keeps the focus when
                            the ban changes; aria-disabled for that too. */}
                            <Button
                                size="small"
                                variant="outlined"
                                aria-label={t(
                                    isBanned
                                        ? 'users.unbanFor'
                                        : 'users.banFor',
                                    { target: label }
                                )}
                                aria-disabled={unban.isPending}
                                onClick={(e) => {
                                    if (unban.isPending) return;
                                    if (isBanned) void onUnban();
                                    else onBan(e.currentTarget);
                                }}
                            >
                                {t(isBanned ? 'users.unban' : 'users.ban')}
                            </Button>
                            <Button
                                size="small"
                                variant="outlined"
                                color="error"
                                aria-label={t('users.deleteFor', {
                                    target: label,
                                })}
                                onClick={(e) => onDelete(e.currentTarget)}
                            >
                                {t('users.delete')}
                            </Button>
                        </>
                    )}
                    {user.profileTakenDown && (
                        <Button
                            size="small"
                            variant="outlined"
                            aria-label={t('users.allowProfileFor', {
                                target: label,
                            })}
                            aria-disabled={allowProfile.isPending}
                            onClick={() => {
                                if (!allowProfile.isPending) {
                                    void onAllowProfile();
                                }
                            }}
                        >
                            {t('users.allowProfile')}
                        </Button>
                    )}
                    {removable && (
                        <Button
                            size="small"
                            variant="outlined"
                            color="error"
                            aria-label={t('profileReports.removeUsernameFor', {
                                name: `@${removable.username}`,
                            })}
                            onClick={(e) =>
                                onRemoveUsername(removable, e.currentTarget)
                            }
                        >
                            {t('profileReports.removeUsername')}
                        </Button>
                    )}
                </Stack>
            </Stack>
        </Paper>
    );
};

type Target = { userId: string; reauthFailed: boolean };

const UsersSection = () => {
    const { t } = useTranslation(NAMESPACES);
    const [searchParams, setSearchParams] = useSearchParams();
    const headingRef = useRef<HTMLHeadingElement>(null);
    const listRef = useRef<HTMLUListElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const deleteButtonRef = useRef<HTMLElement | null>(null);
    // Index of the first user a Load more is expected to add, and its search.
    const pendingFocusRef = useRef<{ index: number; query: string } | null>(
        null
    );
    // Kept out of the URL: people's emails don't belong in browser history.
    const [draft, setDraft] = useState('');
    const [query, setQuery] = useState('');
    const [done, setDone] = useState('');
    // Back from a provider sign-in made to confirm a deletion, reopen it.
    const [target, setTarget] = useState<Target | null>(() => {
        const userId = searchParams.get(DELETE_PARAM);
        return userId
            ? { userId, reauthFailed: searchParams.has('error') }
            : null;
    });
    const [confirming, setConfirming] = useState(target !== null);
    const deletedRef = useRef(false);
    const banButtonRef = useRef<HTMLElement | null>(null);
    const [banTarget, setBanTarget] = useState<AdminUser | null>(null);
    const [banning, setBanning] = useState(false);
    const removeUsername = useRemoveUsername();
    const removeButtonRef = useRef<HTMLElement | null>(null);
    const [removeTarget, setRemoveTarget] = useState<RemovableUsername | null>(
        null
    );
    const [removing, setRemoving] = useState(false);

    useEffect(() => {
        const stale = [DELETE_PARAM, 'error', 'error_description'];
        if (!stale.some((name) => searchParams.has(name))) return;
        const rest = new URLSearchParams(searchParams);
        stale.forEach((name) => rest.delete(name));
        setSearchParams(rest, { replace: true });
    }, [searchParams, setSearchParams]);

    useEffect(() => {
        const id = setTimeout(
            () => setQuery(activeQuery(draft)),
            SEARCH_DEBOUNCE_MS
        );
        return () => clearTimeout(id);
    }, [draft]);

    const {
        data,
        isError,
        refetch,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
        isFetchNextPageError,
        isPlaceholderData,
    } = useAdminUsers(query);
    // A page refetched after a deletion can overlap the one before it.
    const users = useMemo(() => {
        const all = data?.pages.flatMap((page) => page.users) ?? [];
        return [...new Map(all.map((user) => [user.id, user])).values()];
    }, [data]);
    const shown = users.length;
    const total = data?.pages.at(-1)?.total ?? 0;
    const isBusy = isFetchingNextPage || isPlaceholderData;

    // As on Explore: focus goes to the first new user once the page lands.
    useEffect(() => {
        const pending = pendingFocusRef.current;
        if (pending === null || isFetchingNextPage) return;
        pendingFocusRef.current = null;
        if (pending.query !== query) return;
        const added =
            listRef.current?.children[
                pending.index
            ]?.querySelector<HTMLElement>('h3');
        if (added) added.focus();
        else if (!hasNextPage && !isFetchNextPageError) {
            headingRef.current?.focus();
        }
    }, [shown, isFetchingNextPage, hasNextPage, isFetchNextPageError, query]);

    const onLoadMore = () => {
        if (isBusy) return;
        pendingFocusRef.current = { index: shown, query };
        void fetchNextPage();
    };

    const onClear = () => {
        setDraft('');
        setQuery('');
        searchRef.current?.focus();
    };

    const askDelete = (userId: string, button: HTMLElement) => {
        deleteButtonRef.current = button;
        deletedRef.current = false;
        setDone('');
        setTarget({ userId, reauthFailed: false });
        setConfirming(true);
    };

    const askBan = (user: AdminUser, button: HTMLElement) => {
        banButtonRef.current = button;
        setDone('');
        setBanTarget(user);
        setBanning(true);
    };

    const askRemoveUsername = (
        target: RemovableUsername,
        button: HTMLElement
    ) => {
        removeButtonRef.current = button;
        setDone('');
        removeUsername.reset();
        setRemoveTarget(target);
        setRemoving(true);
    };

    const onRemoveUsername = ({ id, username }: RemovableUsername) =>
        removeUsername.mutate(
            { userId: id, username },
            {
                onSuccess: () =>
                    setDone(
                        t('profileReports.usernameRemoved', {
                            name: `@${username}`,
                        })
                    ),
                onError: (error) =>
                    toast.error(
                        t(
                            errorCodeOf(error) === 'USERNAME_CHANGED'
                                ? 'profileReports.changed'
                                : 'reports.failed'
                        )
                    ),
                onSettled: () => setRemoving(false),
            }
        );

    const counts = query
        ? t('explore:community.showingQueryOf', { shown, total, query })
        : t('explore:community.showingOf', { shown, total });
    const summary = shown === 0 && query ? t('users.empty', { query }) : counts;
    let status = '';
    if (isPlaceholderData) status = t('loading');
    else if (data === undefined) status = isError ? '' : t('loading');
    else if (isFetchNextPageError) status = t('users.loadMoreFailed');
    else status = summary;

    const list = () => {
        if (data === undefined) {
            return isError ? (
                <Alert
                    severity="error"
                    role="alert"
                    action={
                        <Button
                            color="inherit"
                            size="small"
                            onClick={() => void refetch()}
                        >
                            {t('explore:community.retry')}
                        </Button>
                    }
                >
                    {t('users.loadFailed')}
                </Alert>
            ) : (
                <Typography aria-hidden="true">{t('loading')}</Typography>
            );
        }
        return (
            <Stack
                spacing={2}
                sx={
                    isPlaceholderData
                        ? { opacity: 0.6, transition: 'opacity 0.2s 0.3s' }
                        : undefined
                }
            >
                {/* The status region already announces this line. */}
                <Typography
                    variant="body2"
                    color="text.secondary"
                    aria-hidden="true"
                    sx={{ overflowWrap: 'anywhere' }}
                >
                    {isPlaceholderData ? t('loading') : summary}
                </Typography>
                {shown > 0 && (
                    <Stack
                        component="ul"
                        ref={listRef}
                        spacing={2}
                        aria-labelledby="admin-users"
                        sx={{ listStyle: 'none', p: 0, m: 0 }}
                    >
                        {users.map((user) => (
                            <UserItem
                                key={user.id}
                                user={user}
                                onBan={(button) => askBan(user, button)}
                                onDelete={(button) =>
                                    askDelete(user.id, button)
                                }
                                onRemoveUsername={askRemoveUsername}
                            />
                        ))}
                    </Stack>
                )}
                {isFetchNextPageError && (
                    <Alert severity="error" aria-hidden="true">
                        {t('users.loadMoreFailed')}
                    </Alert>
                )}
                {hasNextPage && (
                    // aria-disabled, not disabled: disabling the focused
                    // button would drop focus to the body mid-load.
                    <Box>
                        <Button
                            variant="contained"
                            onClick={onLoadMore}
                            aria-disabled={isBusy}
                        >
                            {t('explore:community.loadMore')}
                        </Button>
                    </Box>
                )}
            </Stack>
        );
    };

    return (
        <Stack spacing={2} component="section" aria-labelledby="admin-users">
            <Typography
                variant="h5"
                component="h2"
                id="admin-users"
                ref={headingRef}
                tabIndex={-1}
                sx={{ outline: 'none' }}
            >
                {t('users.title')}
            </Typography>
            <Typography variant="body2">{t('users.intro')}</Typography>
            <Typography
                role="status"
                variant="body2"
                sx={{ overflowWrap: 'anywhere' }}
            >
                {done}
            </Typography>
            <TextField
                type="search"
                size="small"
                label={t('users.search')}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                inputRef={searchRef}
                autoComplete="off"
                inputProps={{
                    maxLength: EXPLORE_QUERY_MAX_CHARS,
                    enterKeyHint: 'search',
                }}
                InputProps={{
                    startAdornment: (
                        <InputAdornment position="start">
                            <SearchIcon />
                        </InputAdornment>
                    ),
                    endAdornment: draft ? (
                        <InputAdornment position="end">
                            <IconButton
                                size="small"
                                aria-label={t('explore:search.clear')}
                                onClick={onClear}
                            >
                                <CloseRounded />
                            </IconButton>
                        </InputAdornment>
                    ) : null,
                }}
                sx={{
                    maxWidth: '26rem',
                    // Our labelled clear button replaces the native one.
                    '& input::-webkit-search-cancel-button': {
                        display: 'none',
                    },
                }}
            />
            <VisuallyHidden role="status">{status}</VisuallyHidden>
            {list()}
            {banTarget && (
                <BanUserDialog
                    key={banTarget.id}
                    open={banning}
                    user={banTarget}
                    onClose={() => setBanning(false)}
                    onBanned={(label) => {
                        toast.success(t('users.bannedDone', { target: label }));
                        setBanning(false);
                    }}
                    onExited={() => {
                        const button = banButtonRef.current;
                        (button?.isConnected
                            ? button
                            : headingRef.current
                        )?.focus();
                        setBanTarget(null);
                    }}
                />
            )}
            {removeTarget && (
                <RemoveUsernameDialog
                    open={removing}
                    username={removeTarget.username}
                    email={removeTarget.email}
                    busy={removeUsername.isPending}
                    onClose={() => setRemoving(false)}
                    onConfirm={() => onRemoveUsername(removeTarget)}
                    onExited={() => {
                        const button = removeButtonRef.current;
                        if (removeUsername.isSuccess || !button?.isConnected) {
                            headingRef.current?.focus();
                        } else {
                            button.focus();
                        }
                        setRemoveTarget(null);
                    }}
                />
            )}
            {target && (
                <DeleteUserDialog
                    key={target.userId}
                    open={confirming}
                    userId={target.userId}
                    reauthFailed={target.reauthFailed}
                    onClose={() => setConfirming(false)}
                    onDeleted={(label) => {
                        deletedRef.current = true;
                        setDone(t('users.deleted', { target: label }));
                        setConfirming(false);
                    }}
                    onExited={() => {
                        // After a deletion, by this admin or another, the
                        // button that opened it is gone.
                        const button = deleteButtonRef.current;
                        if (deletedRef.current || !button?.isConnected) {
                            headingRef.current?.focus();
                        } else {
                            button.focus();
                        }
                        setTarget(null);
                    }}
                />
            )}
        </Stack>
    );
};

export default UsersSection;
