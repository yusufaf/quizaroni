import {
    lazy,
    type ReactNode,
    useEffect,
    useId,
    useRef,
    useState,
} from 'react';
import {
    Alert,
    Avatar,
    Box,
    Button,
    LinearProgress,
    Radio,
    TextField,
    Typography,
} from '@mui/material';
import {
    type OwnPublicProfile,
    PASTA_IDS,
    PROFILE_ABOUT_MAX_CHARS,
    type PastaId,
    profileAboutProblem,
    SUBJECT_IDS,
    type SubjectId,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import MountOnFirstOpen from 'shared/components/MountOnFirstOpen/MountOnFirstOpen';
import PastaShape from 'shared/components/PastaShape/PastaShape';
import UnsavedChangesDialog from 'shared/components/UnsavedChangesDialog/UnsavedChangesDialog';
import { QUERY_PARAMS } from 'shared/constants';
import { useUnsavedChangesGuard } from 'shared/hooks/useUnsavedChangesGuard';
import type { User } from 'shared/types';
import { isHttpStatus } from 'state/api/apiClient';
import {
    type ProfileDraft,
    useOwnPublicProfile,
    useSavePublicProfile,
    useTurnOffPublicProfile,
} from 'state/api/publicProfileAPI';
import { useGetAllStudysets } from 'state/api/studysetsAPI';
import ProfileAudience from './ProfileAudience';
import { ProfileIsOn, StatusHeading } from './ProfileStatus';
import TrophyCasePicker, { type PickableSet } from './TrophyCasePicker';
import { usePresetAvatar } from './usePresetAvatar';
import UsernameDialog from './UsernameDialog';

// Lazy for the same reason as in ProfileCard: it brings DiceBear along.
const ProfilePictureDialog = lazy(() => import('./ProfilePictureDialog'));

const TOAST_OPTIONS = { position: toast.POSITION.BOTTOM_LEFT };

const ABOUT_PROBLEM_KEYS = {
    too_long: 'settings.aboutTooLong',
    email: 'settings.aboutEmail',
    link: 'settings.aboutLink',
} as const;

const savedDraft = (profile: OwnPublicProfile): ProfileDraft => ({
    about: profile.about,
    favoriteSubject: profile.favoriteSubject,
    favoritePasta: profile.favoritePasta,
    pinnedSets: profile.pinnedSets,
});

const isSame = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);

type RowProps = {
    title: string;
    value?: string;
    note?: string;
    art?: ReactNode;
    action: string;
    /** Names the button on its own, starting with what it shows. */
    actionLabel: string;
    onClick: () => void;
};

const AccountRow = ({
    title,
    value,
    note,
    art,
    action,
    actionLabel,
    onClick,
}: RowProps) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography component="h3" sx={{ fontWeight: 600 }}>
                {title}
            </Typography>
            {value && (
                <Typography sx={{ overflowWrap: 'anywhere' }}>
                    {value}
                </Typography>
            )}
            {note && (
                <Typography variant="body2" color="text.secondary">
                    {note}
                </Typography>
            )}
        </Box>
        {art}
        <Button
            variant="outlined"
            color="inherit"
            aria-label={actionLabel}
            onClick={onClick}
            sx={{ minHeight: '2.75rem', flex: 'none' }}
        >
            {action}
        </Button>
    </Box>
);

type PastaPickerProps = {
    value: PastaId | null;
    onChange: (value: PastaId | null) => void;
};

const PastaPicker = ({ value, onChange }: PastaPickerProps) => {
    const { t } = useTranslation(['publicProfile', 'common']);
    const name = useId();

    return (
        <Box component="fieldset" sx={{ m: 0, p: 0, border: 0, minWidth: 0 }}>
            <Typography
                component="legend"
                sx={{ fontWeight: 600, p: 0, pb: 1 }}
            >
                {t('facts.pasta')}
            </Typography>
            <Box
                sx={{
                    display: 'grid',
                    gap: 1,
                    gridTemplateColumns:
                        'repeat(auto-fill, minmax(min(6.75rem, 100%), 1fr))',
                }}
            >
                {[null, ...PASTA_IDS].map((pasta) => {
                    const isSelected = pasta === value;
                    return (
                        <Box
                            component="label"
                            key={pasta ?? 'none'}
                            sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 0.5,
                                pt: 1.25,
                                pb: 0.5,
                                px: 0.5,
                                borderRadius: '0.625rem',
                                // An outline too, so the cards don't shift.
                                border: 1,
                                borderColor: isSelected
                                    ? 'text.primary'
                                    : 'text.secondary',
                                boxShadow: (theme) =>
                                    isSelected
                                        ? `inset 0 0 0 2px ${theme.palette.text.primary}`
                                        : 'none',
                                cursor: 'pointer',
                                '--pasta-bg': (theme) => ({
                                    xs: theme.palette.background.default,
                                    md: theme.palette.background.paper,
                                }),
                            }}
                        >
                            {pasta ? (
                                <PastaShape name={pasta} size="2.75rem" />
                            ) : (
                                <Box
                                    aria-hidden="true"
                                    sx={{
                                        boxSizing: 'border-box',
                                        width: '2.75rem',
                                        height: '2.75rem',
                                        border: '2px dashed',
                                        borderColor: 'text.secondary',
                                        borderRadius: '50%',
                                    }}
                                />
                            )}
                            <Box
                                component="span"
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    fontWeight: isSelected ? 700 : 400,
                                }}
                            >
                                <Radio
                                    size="small"
                                    name={name}
                                    checked={isSelected}
                                    onChange={() => onChange(pasta)}
                                    sx={{ p: 0.75 }}
                                />
                                {pasta
                                    ? t(`common:landing.pasta.${pasta}`)
                                    : t('settings.none')}
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
};

type EditorProps = {
    userData: User;
    profile: OwnPublicProfile;
    publicSets: PickableSet[];
    otherSets: number;
};

const ProfileEditor = ({
    userData,
    profile,
    publicSets,
    otherSets,
}: EditorProps) => {
    const { t } = useTranslation(['publicProfile', 'common', 'profile']);
    const { availability, enabled } = profile;
    const { username } = userData;
    const isOn = enabled && availability === 'ok';
    const needsUsername = availability === 'needs_username';
    const isDown = availability === 'taken_down';

    const headingRef = useRef<HTMLHeadingElement>(null);
    const aboutRef = useRef<HTMLTextAreaElement>(null);
    const id = useId();
    const [dialog, setDialog] = useState<'username' | 'avatar' | null>(null);
    // Only what was changed here, so a refetch updates the rest.
    const [edits, setEdits] = useState<Partial<ProfileDraft>>({});
    const [checkAbout, setCheckAbout] = useState(false);
    const save = useSavePublicProfile();
    const turnOff = useTurnOffPublicProfile();
    const hasPreset = usePresetAvatar(userData);

    const saved = savedDraft(profile);
    const draft: ProfileDraft = { ...saved, ...edits };
    const isDirty = !isSame(draft, saved);
    const { blocker } = useUnsavedChangesGuard(isDirty, {
        param: QUERY_PARAMS.PROFILE_TAB,
    });
    const edit = (change: Partial<ProfileDraft>) =>
        setEdits((current) => ({ ...current, ...change }));

    const problem = profileAboutProblem(draft.about);
    const aboutError =
        problem && (checkAbout || problem === 'too_long')
            ? t(ABOUT_PROBLEM_KEYS[problem], { max: PROFILE_ABOUT_MAX_CHARS })
            : null;

    // Going on or off, or getting a username, replaces the buttons that did
    // it, so the heading that says so takes the focus.
    const state = `${availability} ${enabled}`;
    const focusHeadingOn = useRef<string | null>(null);
    useEffect(() => {
        if (focusHeadingOn.current === null) return;
        if (focusHeadingOn.current === state) return;
        focusHeadingOn.current = null;
        headingRef.current?.focus();
    }, [state]);

    const onSave = async (turnOn: boolean) => {
        if (save.isPending) return;
        setCheckAbout(true);
        if (problem) {
            aboutRef.current?.focus();
            return;
        }
        const sent = draft;
        if (turnOn) focusHeadingOn.current = state;
        try {
            await save.mutateAsync({ draft: sent, turnOn });
            // Anything typed while it was saving is still unsaved.
            setEdits((current) =>
                isSame({ ...sent, ...current }, sent) ? {} : current
            );
            setCheckAbout(false);
            toast.success(t('settings.saved'), TOAST_OPTIONS);
        } catch (error) {
            focusHeadingOn.current = null;
            toast.error(
                t(
                    isHttpStatus(error, 403)
                        ? 'settings.unavailable'
                        : 'settings.saveFailed'
                ),
                TOAST_OPTIONS
            );
        }
    };

    const onTurnOff = async () => {
        if (turnOff.isPending) return;
        focusHeadingOn.current = state;
        try {
            await turnOff.mutateAsync(undefined);
        } catch {
            focusHeadingOn.current = null;
            toast.error(t('settings.turnOffFailed'), TOAST_OPTIONS);
        }
    };

    const status = () => {
        if (needsUsername) {
            const count = publicSets.length;
            return (
                <StatusHeading
                    title={t('settings.nameTitle')}
                    headingRef={headingRef}
                >
                    <Typography sx={{ maxWidth: '42.5rem' }}>
                        {count > 0
                            ? t('settings.nameBodySets', { count })
                            : t('settings.nameBody')}
                    </Typography>
                    <Button
                        variant="contained"
                        onClick={() => setDialog('username')}
                        sx={{ mt: 1, minHeight: '2.75rem' }}
                    >
                        {t('settings.chooseUsername')}
                    </Button>
                </StatusHeading>
            );
        }
        if (isOn && username) {
            return (
                <ProfileIsOn
                    username={username}
                    headingRef={headingRef}
                    isTurningOff={turnOff.isPending}
                    onTurnOff={() => void onTurnOff()}
                />
            );
        }
        return (
            <StatusHeading
                title={t(isDown ? 'settings.downTitle' : 'settings.offTitle')}
                headingRef={headingRef}
            >
                <Typography sx={{ maxWidth: '42.5rem' }}>
                    {t(isDown ? 'settings.downBody' : 'settings.offBody')}
                </Typography>
            </StatusHeading>
        );
    };

    const saveButton = (
        label: string,
        turnOn: boolean,
        variant: 'contained' | 'outlined'
    ) => (
        <Button
            variant={variant}
            color={variant === 'outlined' ? 'inherit' : 'primary'}
            aria-disabled={save.isPending}
            onClick={() => void onSave(turnOn)}
            sx={{
                minHeight: '3rem',
                width: { xs: '100%', sm: 'auto' },
                ...(variant === 'outlined' && {
                    '&, &:hover': { borderWidth: 2 },
                }),
            }}
        >
            {label}
        </Button>
    );

    return (
        <Box
            sx={{
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                gap: { xs: 2.5, md: 3 },
            }}
        >
            {status()}
            <Box
                sx={{
                    display: 'flex',
                    flexDirection: { xs: 'column', lg: 'row-reverse' },
                    alignItems: { lg: 'flex-start' },
                    gap: { xs: 3, lg: 4.5 },
                }}
            >
                <ProfileAudience
                    isOn={isOn}
                    publicSets={publicSets.length}
                    otherSets={otherSets}
                />
                <Box
                    sx={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 3,
                    }}
                >
                    {username && (
                        <AccountRow
                            title={t('settings.username')}
                            value={username}
                            note={isOn ? t('settings.usernameNote') : undefined}
                            action={t('settings.change')}
                            actionLabel={t('settings.changeUsername')}
                            onClick={() => setDialog('username')}
                        />
                    )}
                    <AccountRow
                        title={t('settings.avatar')}
                        note={
                            hasPreset === false
                                ? t('settings.avatarNote')
                                : undefined
                        }
                        art={
                            <Avatar
                                aria-hidden="true"
                                alt=""
                                src={
                                    hasPreset === false
                                        ? undefined
                                        : userData.metadata.avatar?.value
                                }
                                sx={{
                                    width: 56,
                                    height: 56,
                                    fontSize: '1.75rem',
                                    '& .MuiAvatar-img': {
                                        backgroundColor:
                                            'other.accentFill.main',
                                    },
                                }}
                            >
                                {username?.charAt(0).toUpperCase() ?? null}
                            </Avatar>
                        }
                        action={t(
                            hasPreset === false
                                ? 'settings.choose'
                                : 'settings.change'
                        )}
                        actionLabel={t(
                            hasPreset === false
                                ? 'settings.chooseAvatar'
                                : 'settings.changeAvatar'
                        )}
                        onClick={() => setDialog('avatar')}
                    />
                    <Box
                        sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 0.75,
                        }}
                    >
                        <Typography
                            component="label"
                            htmlFor={`${id}-about`}
                            sx={{ fontWeight: 600 }}
                        >
                            {t('settings.about')}
                        </Typography>
                        <Typography id={`${id}-hint`}>
                            {t('settings.aboutHint')}
                        </Typography>
                        <TextField
                            hiddenLabel
                            multiline
                            minRows={3}
                            id={`${id}-about`}
                            inputRef={aboutRef}
                            value={draft.about}
                            onChange={(e) => edit({ about: e.target.value })}
                            onBlur={() => setCheckAbout(true)}
                            error={aboutError !== null}
                            inputProps={{
                                'aria-describedby': `${id}-hint ${id}-count${
                                    aboutError ? ` ${id}-error` : ''
                                }`,
                            }}
                        />
                        <Box
                            sx={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: 2,
                            }}
                        >
                            <Typography
                                variant="body2"
                                color="error"
                                id={`${id}-error`}
                                role="status"
                            >
                                {aboutError}
                            </Typography>
                            <Typography
                                variant="body2"
                                color="text.secondary"
                                id={`${id}-count`}
                                sx={{ flex: 'none' }}
                            >
                                {t('settings.aboutCount', {
                                    used: draft.about.length,
                                    max: PROFILE_ABOUT_MAX_CHARS,
                                })}
                            </Typography>
                        </Box>
                    </Box>
                    <Box
                        sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 0.75,
                        }}
                    >
                        <Typography
                            component="label"
                            htmlFor={`${id}-subject`}
                            sx={{ fontWeight: 600 }}
                        >
                            {t('facts.subject')}
                        </Typography>
                        <TextField
                            select
                            hiddenLabel
                            id={`${id}-subject`}
                            SelectProps={{ native: true }}
                            value={draft.favoriteSubject ?? ''}
                            onChange={(e) =>
                                edit({
                                    favoriteSubject:
                                        (e.target.value as SubjectId) || null,
                                })
                            }
                        >
                            <option value="">{t('settings.none')}</option>
                            {SUBJECT_IDS.map((subject) => (
                                <option key={subject} value={subject}>
                                    {t(`common:subjects.${subject}`)}
                                </option>
                            ))}
                        </TextField>
                    </Box>
                    <PastaPicker
                        value={draft.favoritePasta}
                        onChange={(favoritePasta) => edit({ favoritePasta })}
                    />
                    <TrophyCasePicker
                        sets={publicSets}
                        value={draft.pinnedSets}
                        onChange={(pinnedSets) => edit({ pinnedSets })}
                    />
                    <Box
                        sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            gap: 1.5,
                            pt: 2.5,
                            borderTop: 1,
                            borderColor: 'divider',
                        }}
                    >
                        {availability === 'ok' && !enabled ? (
                            <>
                                <Typography sx={{ fontWeight: 600 }}>
                                    {t('settings.audience')}
                                </Typography>
                                <Box
                                    sx={{
                                        width: '100%',
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        gap: 1.25,
                                        '& > .MuiButton-root': {
                                            flex: '1 1 14rem',
                                        },
                                    }}
                                >
                                    {/* Neither stands out: it's their call. */}
                                    {saveButton(
                                        t('settings.savePublic'),
                                        true,
                                        'outlined'
                                    )}
                                    {saveButton(
                                        t('settings.saveOff'),
                                        false,
                                        'outlined'
                                    )}
                                </Box>
                            </>
                        ) : (
                            saveButton(
                                needsUsername
                                    ? t('common:buttons.save')
                                    : t('settings.saveChanges'),
                                false,
                                needsUsername ? 'outlined' : 'contained'
                            )
                        )}
                    </Box>
                </Box>
            </Box>
            <UsernameDialog
                open={dialog === 'username'}
                title={t(
                    username
                        ? 'profile:account.changeUsername'
                        : 'settings.chooseUsername'
                )}
                note={isOn ? t('settings.usernameNote') : undefined}
                current={username}
                onClose={() => setDialog(null)}
                onChanged={() => {
                    if (needsUsername) focusHeadingOn.current = state;
                }}
            />
            <MountOnFirstOpen open={dialog === 'avatar'}>
                <ProfilePictureDialog
                    open={dialog === 'avatar'}
                    onClose={() => setDialog(null)}
                    userData={userData}
                />
            </MountOnFirstOpen>
            {blocker.state === 'blocked' && (
                <UnsavedChangesDialog
                    onStay={() => blocker.reset()}
                    onLeave={() => blocker.proceed()}
                />
            )}
        </Box>
    );
};

type Props = { userData: User };

/** Turns the public profile on or off and decides what it says. */
const PublicProfileTab = ({ userData }: Props) => {
    const { t } = useTranslation(['publicProfile', 'explore']);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const profile = useOwnPublicProfile();
    const studysets = useGetAllStudysets();

    if (profile.data && studysets.data) {
        const { availability } = profile.data;
        if (
            availability === 'made_by_teacher' ||
            availability === 'teachers_only'
        ) {
            return (
                <StatusHeading
                    title={t('settings.cantTitle')}
                    headingRef={headingRef}
                >
                    <Typography>
                        {t(
                            availability === 'teachers_only'
                                ? 'settings.teachersOnly'
                                : 'settings.madeByTeacher'
                        )}
                    </Typography>
                </StatusHeading>
            );
        }
        const all = studysets.data.studysets ?? [];
        const publicSets = all.filter(
            ({ metadata }) => metadata.publiclyViewable
        );
        return (
            <ProfileEditor
                userData={userData}
                profile={profile.data}
                publicSets={publicSets}
                otherSets={all.length - publicSets.length}
            />
        );
    }
    if (profile.isError || studysets.isError) {
        return (
            <Alert
                severity="error"
                role="alert"
                action={
                    <Button
                        color="inherit"
                        size="small"
                        onClick={() => {
                            void profile.refetch();
                            void studysets.refetch();
                        }}
                    >
                        {t('explore:community.retry')}
                    </Button>
                }
            >
                {t('settings.loadError')}
            </Alert>
        );
    }
    return (
        <LinearProgress aria-label={t('page.loading')} sx={{ width: '100%' }} />
    );
};

export default PublicProfileTab;
