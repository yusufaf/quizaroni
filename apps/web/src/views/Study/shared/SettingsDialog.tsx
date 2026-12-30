import { useState, useEffect } from 'react';
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Button,
    FormControlLabel,
    Switch,
    Slider,
    Typography,
    Box,
    Divider,
    ToggleButton,
    ToggleButtonGroup,
} from '@mui/material';
import { Settings as SettingsIcon } from '@mui/icons-material';
import { AnswerWith, CardSide, StudySessionSettings } from 'shared/types';
import { useTranslation } from 'react-i18next';
import { useAssignmentSession } from './AssignmentSessionContext';

type SwitchSetting = {
    [K in keyof StudySessionSettings]-?: StudySessionSettings[K] extends boolean
        ? K
        : never;
}[keyof StudySessionSettings];

type Props = {
    open: boolean;
    settings: StudySessionSettings;
    onClose: () => void;
    onSave: (settings: StudySessionSettings) => void;
    // Review's new card limit (#428); other modes have no new cards.
    showNewCardLimit?: boolean;
    // The language of each side, when answers are chosen by language.
    languageNames?: Record<CardSide, string>;
};

const SettingsDialog = ({
    open,
    settings,
    onClose,
    onSave,
    showNewCardLimit = false,
    languageNames,
}: Props) => {
    const { t } = useTranslation('study');
    // An assignment's forced settings can't be changed in its sessions (#280).
    const overrides = useAssignmentSession()?.overrides ?? {};
    const shuffleLocked = 'shuffleCards' in overrides;
    const timerLocked = 'timedMode' in overrides;
    const answerWithLabel = languageNames
        ? t('settings.answerIn')
        : t('settings.answerWith');
    const setByTeacher = (
        <Typography variant="caption" color="text.secondary" component="p">
            {t('settings.setByTeacher')}
        </Typography>
    );
    const difficultyLabels: Record<'easy' | 'medium' | 'hard', string> = {
        easy: t('settings.difficultyEasy'),
        medium: t('settings.difficultyMedium'),
        hard: t('settings.difficultyHard'),
    };
    const [localSettings, setLocalSettings] =
        useState<StudySessionSettings>(settings);

    useEffect(() => {
        if (open) {
            setLocalSettings(settings);
        }
    }, [open, settings]);

    const handleSwitchChange = (field: SwitchSetting) => {
        setLocalSettings((prev) => ({
            ...prev,
            [field]: !prev[field],
        }));
    };

    const handleSliderChange = (_event: Event, value: number | number[]) => {
        setLocalSettings((prev) => ({
            ...prev,
            timePerCard: value as number,
        }));
    };

    const handleNewCardLimitChange = (
        _event: Event,
        value: number | number[]
    ) => {
        setLocalSettings((prev) => ({
            ...prev,
            newCardsPerSession: value as number,
        }));
    };

    const handleAnswerWithChange = (
        _event: React.MouseEvent<HTMLElement>,
        answerWith: AnswerWith | null
    ) => {
        // Exclusive group: clicking the selected button would clear it.
        if (!answerWith) return;
        setLocalSettings((prev) => ({ ...prev, answerWith }));
    };

    const handleDifficultyChange = (difficulty: 'easy' | 'medium' | 'hard') => {
        setLocalSettings((prev) => ({
            ...prev,
            difficulty,
        }));
    };

    const handleSave = () => {
        onSave(localSettings);
        onClose();
    };

    const handleCancel = () => {
        setLocalSettings(settings);
        onClose();
    };

    return (
        <Dialog
            open={open}
            onClose={handleCancel}
            fullWidth
            maxWidth="sm"
            PaperProps={{
                sx: {
                    borderRadius: '1rem',
                    padding: '1rem',
                },
            }}
        >
            <DialogTitle>
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                    }}
                >
                    <SettingsIcon sx={{ color: 'primary.main' }} />
                    <Typography variant="h6" sx={{ fontWeight: 600 }}>
                        {t('settings.title')}
                    </Typography>
                </Box>
            </DialogTitle>

            <DialogContent>
                <Box
                    sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '1.5rem',
                        py: '1rem',
                    }}
                >
                    {/* Card Settings */}
                    <Box>
                        <Typography
                            variant="subtitle2"
                            color="text.secondary"
                            sx={{ mb: '1rem' }}
                        >
                            {t('settings.cardSection')}
                        </Typography>
                        <Box
                            sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.5rem',
                            }}
                        >
                            <Typography variant="body2">
                                {answerWithLabel}
                            </Typography>
                            <ToggleButtonGroup
                                exclusive
                                fullWidth
                                size="small"
                                color="primary"
                                value={localSettings.answerWith}
                                onChange={handleAnswerWithChange}
                                aria-label={answerWithLabel}
                                sx={{ mb: '0.5rem' }}
                            >
                                <ToggleButton value="definition">
                                    {languageNames?.definition ??
                                        t('settings.answerWithDefinition')}
                                </ToggleButton>
                                <ToggleButton value="term">
                                    {languageNames?.term ??
                                        t('settings.answerWithTerm')}
                                </ToggleButton>
                                <ToggleButton value="mixed">
                                    {t('settings.answerWithMixed')}
                                </ToggleButton>
                            </ToggleButtonGroup>
                            <FormControlLabel
                                control={
                                    <Switch
                                        checked={localSettings.shuffleCards}
                                        onChange={() =>
                                            handleSwitchChange('shuffleCards')
                                        }
                                        color="primary"
                                        disabled={shuffleLocked}
                                    />
                                }
                                label={t('settings.shuffleCards')}
                            />
                            {shuffleLocked && setByTeacher}
                            <FormControlLabel
                                control={
                                    <Switch
                                        checked={localSettings.autoAdvance}
                                        onChange={() =>
                                            handleSwitchChange('autoAdvance')
                                        }
                                        color="primary"
                                    />
                                }
                                label={t('settings.autoAdvance')}
                            />
                            <FormControlLabel
                                control={
                                    <Switch
                                        checked={localSettings.hideImages}
                                        onChange={() =>
                                            handleSwitchChange('hideImages')
                                        }
                                        color="primary"
                                    />
                                }
                                label={t('settings.hideImages')}
                            />
                        </Box>
                    </Box>

                    {showNewCardLimit && (
                        <>
                            <Divider />

                            {/* Review Settings */}
                            <Box>
                                <Typography
                                    variant="subtitle2"
                                    color="text.secondary"
                                    sx={{ mb: '1rem' }}
                                >
                                    {t('settings.reviewSection')}
                                </Typography>
                                <Box sx={{ px: '0.5rem' }}>
                                    <Typography variant="body2" gutterBottom>
                                        {t('settings.newCardsPerSession', {
                                            limit: localSettings.newCardsPerSession,
                                        })}
                                    </Typography>
                                    <Slider
                                        value={localSettings.newCardsPerSession}
                                        onChange={handleNewCardLimitChange}
                                        min={1}
                                        max={100}
                                        step={1}
                                        marks={[1, 20, 50, 100].map(
                                            (value) => ({
                                                value,
                                                label: String(value),
                                            })
                                        )}
                                        valueLabelDisplay="auto"
                                        aria-label={t(
                                            'settings.newCardsPerSession',
                                            {
                                                limit: localSettings.newCardsPerSession,
                                            }
                                        )}
                                        sx={{
                                            '& .MuiSlider-markLabel': {
                                                fontSize: '0.75rem',
                                            },
                                        }}
                                    />
                                    <Typography
                                        variant="caption"
                                        color="text.secondary"
                                        sx={{ display: 'block' }}
                                    >
                                        {t('settings.newCardsHint')}
                                    </Typography>
                                </Box>
                            </Box>
                        </>
                    )}

                    <Divider />

                    {/* Audio Settings */}
                    <Box>
                        <Typography
                            variant="subtitle2"
                            color="text.secondary"
                            sx={{ mb: '1rem' }}
                        >
                            {t('settings.audioSection')}
                        </Typography>
                        <FormControlLabel
                            control={
                                <Switch
                                    checked={localSettings.audioEnabled}
                                    onChange={() =>
                                        handleSwitchChange('audioEnabled')
                                    }
                                    color="primary"
                                />
                            }
                            label={t('settings.tts')}
                        />
                    </Box>

                    <Divider />

                    {/* Timer Settings */}
                    <Box>
                        <Typography
                            variant="subtitle2"
                            color="text.secondary"
                            sx={{ mb: '1rem' }}
                        >
                            {t('settings.timerSection')}
                        </Typography>
                        <FormControlLabel
                            control={
                                <Switch
                                    checked={localSettings.timedMode}
                                    onChange={() =>
                                        handleSwitchChange('timedMode')
                                    }
                                    color="primary"
                                    disabled={timerLocked}
                                />
                            }
                            label={t('settings.timedMode')}
                        />
                        {timerLocked && setByTeacher}

                        {localSettings.timedMode && (
                            <Box sx={{ mt: '1.5rem', px: '0.5rem' }}>
                                <Typography variant="body2" gutterBottom>
                                    {t('settings.timePerCard', {
                                        seconds:
                                            localSettings.timePerCard || 30,
                                    })}
                                </Typography>
                                <Slider
                                    value={localSettings.timePerCard || 30}
                                    onChange={handleSliderChange}
                                    disabled={timerLocked}
                                    min={10}
                                    max={120}
                                    step={5}
                                    marks={[10, 30, 60, 120].map((seconds) => ({
                                        value: seconds,
                                        label: t('settings.secondsShort', {
                                            seconds,
                                        }),
                                    }))}
                                    valueLabelDisplay="auto"
                                    sx={{
                                        '& .MuiSlider-markLabel': {
                                            fontSize: '0.75rem',
                                        },
                                    }}
                                />
                            </Box>
                        )}
                    </Box>

                    <Divider />

                    {/* Difficulty Settings */}
                    <Box>
                        <Typography
                            variant="subtitle2"
                            color="text.secondary"
                            sx={{ mb: '1rem' }}
                        >
                            {t('settings.difficultySection')}
                        </Typography>
                        <Box
                            sx={{
                                display: 'flex',
                                gap: '0.5rem',
                            }}
                        >
                            {(['easy', 'medium', 'hard'] as const).map(
                                (difficulty) => (
                                    <Button
                                        key={difficulty}
                                        variant={
                                            localSettings.difficulty ===
                                            difficulty
                                                ? 'contained'
                                                : 'outlined'
                                        }
                                        onClick={() =>
                                            handleDifficultyChange(difficulty)
                                        }
                                        sx={{
                                            flex: 1,
                                        }}
                                    >
                                        {difficultyLabels[difficulty]}
                                    </Button>
                                )
                            )}
                        </Box>
                        <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ display: 'block', mt: '0.5rem' }}
                        >
                            {localSettings.difficulty === 'easy' &&
                                t('settings.difficultyEasyDesc')}
                            {localSettings.difficulty === 'medium' &&
                                t('settings.difficultyMediumDesc')}
                            {localSettings.difficulty === 'hard' &&
                                t('settings.difficultyHardDesc')}
                        </Typography>
                    </Box>
                </Box>
            </DialogContent>

            <DialogActions sx={{ px: '1.5rem', pb: '1rem' }}>
                <Button onClick={handleCancel} variant="outlined">
                    {t('buttons.cancel', { ns: 'common' })}
                </Button>
                <Button onClick={handleSave} variant="contained">
                    {t('settings.saveSettings')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default SettingsDialog;
