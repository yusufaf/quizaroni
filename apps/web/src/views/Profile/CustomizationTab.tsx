import {
    AccessTime as AccessTimeIcon,
    Label,
    Language as LanguageIcon,
    Launch,
    Notifications as NotificationsIcon,
    Palette,
    DateRange as DateRangeIcon,
    Download as DownloadIcon,
    WarningAmber as WarningIcon,
    RecordVoiceOver,
    Vibration,
} from '@mui/icons-material';
import {
    Button,
    Chip,
    CircularProgress,
    MenuItem,
    Select,
    SelectChangeEvent,
    Switch,
    Typography,
} from '@mui/material';
import NamedColorsDialog from 'components/NamedColorsDialog/NamedColorsDialog';
import useSpeechVoices from 'shared/hooks/useSpeechVoices';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    currentLanguage,
    LANGUAGE_OPTIONS,
    SUPPORTED_LANGUAGES,
} from 'i18n/languages';
import {
    DATE_FORMATS,
    DOWNLOAD_FILE_TYPES,
    TIME_FORMATS,
} from 'shared/constants';
import { SimpleFlexContainer } from 'shared/styles/AppStyles';
import { toast } from 'react-toastify';
import {
    PreferredDateFormat,
    UpdateUserMetadataRequest,
    User,
} from 'shared/types';
import { useUpdateUserMetadata } from 'state/api/usersAPI';
import {
    ActionColumn,
    ActionHeader,
    SimpleSelect,
    AccountViewContainer,
} from './ProfileStyles';
import { useGlobalStore } from 'state/stores/global';
import NotificationsDialog from 'views/ViewStudySet/NotificationsDialog/NotificationsDialog';
import { defaultDownloadTypeItems } from 'shared/components/downloadTypeItems';
import AppearanceSection from './Appearance/AppearanceSection';
import ResetCustomizationSection from './ResetCustomizationSection';

const LOADING_IDS = {
    DATE_FORMAT: 'preferredDateFormat',
    TIME_FORMAT: 'preferredTimeFormat',
    SHOW_SECONDS: 'showSeconds',
    CONFIRM_DESTRUCTIVE: 'confirmDestructiveActions',
    DOWNLOAD_FORMAT: 'defaultDownloadFormat',
    TTS_VOICE: 'ttsVoice',
    HAPTICS_ENABLED: 'hapticsEnabled',
};

type Props = {
    userData: User;
};

const CustomizationTab = ({ userData }: Props) => {
    const { t, i18n } = useTranslation();

    const {
        setNamedColorsDialogProps,
        setLabelsDialogProps,
        namedColorsDialogProps,
    } = useGlobalStore();

    const {
        labels = [],
        metadata: {
            preferredDateFormat,
            preferredTimeFormat = TIME_FORMATS.TWELVE_HOUR,
            showSeconds = false,
            confirmDestructiveActions,
            defaultDownloadFormat = DOWNLOAD_FILE_TYPES.JSON,
            ttsVoice = '',
            hapticsEnabled = true,
        },
    } = userData;

    const [loadingID, setLoadingID] = useState<string>('');
    const [notificationsDialogOpen, setNotificationsDialogOpen] =
        useState(false);

    const dateFormatLoading = useMemo(() => {
        return loadingID === LOADING_IDS.DATE_FORMAT;
    }, [loadingID]);

    const timeFormatLoading = useMemo(() => {
        return loadingID === LOADING_IDS.TIME_FORMAT;
    }, [loadingID]);

    const secondsLoading = useMemo(() => {
        return loadingID === LOADING_IDS.SHOW_SECONDS;
    }, [loadingID]);

    const confirmDestructiveLoading = useMemo(() => {
        return loadingID === LOADING_IDS.CONFIRM_DESTRUCTIVE;
    }, [loadingID]);

    const downloadFormatLoading = useMemo(() => {
        return loadingID === LOADING_IDS.DOWNLOAD_FORMAT;
    }, [loadingID]);

    const ttsVoiceLoading = useMemo(() => {
        return loadingID === LOADING_IDS.TTS_VOICE;
    }, [loadingID]);

    const hapticsLoading = useMemo(() => {
        return loadingID === LOADING_IDS.HAPTICS_ENABLED;
    }, [loadingID]);

    const { voices } = useSpeechVoices();

    const { mutateAsync: updateUserMetadata } = useUpdateUserMetadata();

    // #region Named Colors
    const openNamedColorsDialog = () => {
        setNamedColorsDialogProps({
            open: true,
        });
    };
    // #endregion

    // #region Labels
    const showManageLabelsDialog = () => {
        setLabelsDialogProps({
            open: true,
        });
    };
    // #endregion

    // #region Date Format, Time Format, Default Download Format
    // The controls render from the server query, so a failed save already
    // shows the old value; the toast says why it didn't change.
    const saveSetting = (
        loadingId: string,
        updates: UpdateUserMetadataRequest['updates']
    ) => {
        setLoadingID(loadingId);
        void updateUserMetadata({ updates })
            .catch(() => toast.error(t('errors.saveFailed')))
            .finally(() => setLoadingID(''));
    };

    const handleSelectChange = (event: SelectChangeEvent<unknown>) =>
        saveSetting(event.target.name, {
            [event.target.name]: event.target.value,
        });

    const handleShowSecondsToggle = (
        event: React.ChangeEvent<HTMLInputElement>
    ) =>
        saveSetting(LOADING_IDS.SHOW_SECONDS, {
            showSeconds: event.target.checked,
        });

    const handleConfirmDestructiveToggle = (
        event: React.ChangeEvent<HTMLInputElement>
    ) =>
        saveSetting(LOADING_IDS.CONFIRM_DESTRUCTIVE, {
            confirmDestructiveActions: event.target.checked,
        });

    const handleHapticsToggle = (event: React.ChangeEvent<HTMLInputElement>) =>
        saveSetting(LOADING_IDS.HAPTICS_ENABLED, {
            hapticsEnabled: event.target.checked,
        });

    // #endregion

    // #region Language
    const handleLanguageChange = (event: SelectChangeEvent<unknown>) => {
        i18n.changeLanguage(event.target.value as string);
    };
    // #endregion

    return (
        <AccountViewContainer>
            <AppearanceSection />
            <ActionColumn>
                <ActionHeader>
                    <LanguageIcon />
                    <Typography variant="h6" component="h2">
                        {t('profile.interfaceLanguage')}
                    </Typography>
                </ActionHeader>
                <SimpleFlexContainer style={{ gap: '1rem' }}>
                    <SimpleSelect
                        value={currentLanguage(i18n.resolvedLanguage)}
                        onChange={handleLanguageChange}
                        renderValue={(code) =>
                            SUPPORTED_LANGUAGES[currentLanguage(String(code))]
                                .nativeName
                        }
                        sx={{
                            height: '2.5rem',
                            width: '12rem',
                        }}
                    >
                        {LANGUAGE_OPTIONS.map(
                            ({ code, nativeName, status }) => (
                                <MenuItem
                                    key={code}
                                    value={code}
                                    lang={code}
                                    sx={{ gap: '0.5rem' }}
                                >
                                    {nativeName}
                                    {status === 'beta' && (
                                        <Chip
                                            label={t('profile.betaLanguage')}
                                            size="small"
                                            variant="outlined"
                                        />
                                    )}
                                </MenuItem>
                            )
                        )}
                    </SimpleSelect>
                </SimpleFlexContainer>
            </ActionColumn>
            <ActionColumn>
                <ActionHeader>
                    <Label />
                    <Typography variant="h6" component="h2">
                        {t('profile.labels')}
                    </Typography>
                </ActionHeader>
                <Button
                    variant="outlined"
                    startIcon={<Launch />}
                    onClick={showManageLabelsDialog}
                >
                    {t('profile.manageLabels')}
                </Button>
            </ActionColumn>
            <ActionColumn>
                <ActionHeader>
                    <Palette />
                    <Typography variant="h6" component="h2">
                        {t('profile.namedColors')}
                    </Typography>
                </ActionHeader>
                <Button
                    variant="outlined"
                    startIcon={<Launch />}
                    onClick={openNamedColorsDialog}
                >
                    {t('profile.manageNamedColors')}
                </Button>
                {namedColorsDialogProps.open && <NamedColorsDialog />}
            </ActionColumn>
            <ActionColumn>
                <ActionHeader>
                    <NotificationsIcon />
                    <Typography variant="h6" component="h2">
                        {t('profile.notifications')}
                    </Typography>
                </ActionHeader>
                <Button
                    variant="outlined"
                    startIcon={<Launch />}
                    onClick={() => setNotificationsDialogOpen(true)}
                >
                    {t('profile.manageNotifications')}
                </Button>
                <NotificationsDialog
                    open={notificationsDialogOpen}
                    onClose={() => setNotificationsDialogOpen(false)}
                />
            </ActionColumn>
            <ActionColumn>
                <ActionHeader>
                    <DateRangeIcon />
                    <Typography variant="h6" component="h2">
                        {t('profile.dateFormat')}
                    </Typography>
                </ActionHeader>
                <SimpleFlexContainer style={{ gap: '1rem' }}>
                    <SimpleSelect
                        value={preferredDateFormat}
                        onChange={handleSelectChange}
                        disabled={dateFormatLoading}
                        name={LOADING_IDS.DATE_FORMAT}
                        sx={{
                            height: '2.5rem',
                            width: '10rem',
                        }}
                    >
                        {Object.entries(DATE_FORMATS).map(([key, value]) => (
                            <MenuItem key={key} value={value}>
                                {value}
                            </MenuItem>
                        ))}
                    </SimpleSelect>
                    {dateFormatLoading && <CircularProgress size={24} />}{' '}
                </SimpleFlexContainer>
            </ActionColumn>
            <ActionColumn sx={{ width: '100%' }}>
                <ActionHeader>
                    <AccessTimeIcon />
                    <Typography variant="h6" component="h2">
                        {t('profile.timeFormat')}
                    </Typography>
                </ActionHeader>
                <SimpleFlexContainer style={{ gap: '1rem' }}>
                    <SimpleSelect
                        value={preferredTimeFormat}
                        onChange={handleSelectChange}
                        disabled={timeFormatLoading}
                        name={LOADING_IDS.TIME_FORMAT}
                        sx={{
                            height: '2.5rem',
                            minWidth: 'min(14rem, 100%)',
                        }}
                    >
                        <MenuItem value={TIME_FORMATS.TWELVE_HOUR}>
                            {t('profile.twelveHour')}
                        </MenuItem>
                        <MenuItem value={TIME_FORMATS.TWENTY_FOUR_HOUR}>
                            {t('profile.twentyFourHour')}
                        </MenuItem>
                    </SimpleSelect>
                    {timeFormatLoading && <CircularProgress size={24} />}{' '}
                </SimpleFlexContainer>
            </ActionColumn>
            <ActionColumn>
                <ActionHeader>
                    <AccessTimeIcon />
                    <Typography variant="h6" component="h2">
                        {t('profile.showSecondsInTimestamps')}
                    </Typography>
                </ActionHeader>
                <SimpleFlexContainer
                    style={{ gap: '1rem', alignItems: 'center' }}
                >
                    <Switch
                        checked={showSeconds}
                        onChange={handleShowSecondsToggle}
                        disabled={secondsLoading}
                        inputProps={{
                            'aria-label': t('profile.showSecondsInTimestamps'),
                        }}
                    />
                    {secondsLoading && <CircularProgress size={24} />}{' '}
                </SimpleFlexContainer>
            </ActionColumn>
            <ActionColumn>
                <ActionHeader>
                    <WarningIcon />
                    <Typography variant="h6" component="h2">
                        {t('profile.confirmDestructiveActions')}
                    </Typography>
                </ActionHeader>
                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: '0.5rem' }}
                >
                    {t('profile.confirmDestructiveActionsDescription')}
                </Typography>
                <SimpleFlexContainer
                    style={{ gap: '1rem', alignItems: 'center' }}
                >
                    <Switch
                        checked={confirmDestructiveActions !== false}
                        onChange={handleConfirmDestructiveToggle}
                        disabled={confirmDestructiveLoading}
                        inputProps={{
                            'aria-label': t(
                                'profile.confirmDestructiveActions'
                            ),
                        }}
                    />
                    {confirmDestructiveLoading && (
                        <CircularProgress size={24} />
                    )}
                </SimpleFlexContainer>
            </ActionColumn>
            <ActionColumn>
                <ActionHeader>
                    <DownloadIcon />
                    <Typography variant="h6" component="h2">
                        {t('profile.defaultDownloadFormat')}
                    </Typography>
                </ActionHeader>
                <SimpleFlexContainer style={{ gap: '1rem' }}>
                    <SimpleSelect
                        value={defaultDownloadFormat}
                        onChange={handleSelectChange}
                        disabled={downloadFormatLoading}
                        name={LOADING_IDS.DOWNLOAD_FORMAT}
                        sx={{
                            height: '2.5rem',
                            width: '10rem',
                        }}
                    >
                        {defaultDownloadTypeItems}
                    </SimpleSelect>
                    {downloadFormatLoading && (
                        <CircularProgress size={24} />
                    )}{' '}
                </SimpleFlexContainer>
            </ActionColumn>
            <ActionColumn sx={{ width: '100%' }}>
                <ActionHeader>
                    <RecordVoiceOver />
                    <Typography variant="h6" component="h2">
                        {t('profile.ttsVoice')}
                    </Typography>
                </ActionHeader>
                <SimpleFlexContainer style={{ gap: '1rem' }}>
                    <SimpleSelect
                        value={ttsVoice}
                        onChange={handleSelectChange}
                        disabled={ttsVoiceLoading}
                        displayEmpty
                        name={LOADING_IDS.TTS_VOICE}
                        sx={{
                            height: '2.5rem',
                            minWidth: 'min(16rem, 100%)',
                        }}
                    >
                        <MenuItem value="">
                            {t('profile.defaultTtsVoice')}
                        </MenuItem>
                        {voices.map((voice) => (
                            <MenuItem
                                key={voice.voiceURI}
                                value={voice.voiceURI}
                            >
                                {voice.name} ({voice.lang})
                            </MenuItem>
                        ))}
                    </SimpleSelect>
                    {ttsVoiceLoading && <CircularProgress size={24} />}{' '}
                </SimpleFlexContainer>
            </ActionColumn>
            <ActionColumn>
                <ActionHeader>
                    <Vibration />
                    <Typography variant="h6" component="h2">
                        {t('profile.hapticFeedback')}
                    </Typography>
                </ActionHeader>
                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: '0.5rem' }}
                >
                    {t('profile.hapticFeedbackDescription')}
                </Typography>
                <SimpleFlexContainer
                    style={{ gap: '1rem', alignItems: 'center' }}
                >
                    <Switch
                        checked={hapticsEnabled}
                        onChange={handleHapticsToggle}
                        disabled={hapticsLoading}
                        inputProps={{
                            'aria-label': t('profile.hapticFeedback'),
                        }}
                    />
                    {hapticsLoading && <CircularProgress size={24} />}
                </SimpleFlexContainer>
            </ActionColumn>
            <ResetCustomizationSection />
        </AccountViewContainer>
    );
};

export default CustomizationTab;
