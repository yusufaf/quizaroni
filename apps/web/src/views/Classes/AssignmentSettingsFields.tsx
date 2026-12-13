import {
    Alert,
    Checkbox,
    FormControl,
    FormControlLabel,
    FormGroup,
    FormLabel,
    Stack,
    Switch,
    TextField,
} from '@mui/material';
import {
    ASSIGNABLE_STUDY_MODES,
    type AssignableStudyMode,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import {
    type AssignmentSettingsDraft,
    parseOptionalInt,
    RANGES,
    type SettingKey,
} from './assignmentSettingsDraft';
import { modeLabel } from './assignmentSettingsSummary';

type Props = {
    value: AssignmentSettingsDraft;
    onChange: (next: AssignmentSettingsDraft, changed: SettingKey) => void;
    disabled?: boolean;
};

type NumberKey = 'timePerCard' | 'maxAttempts' | 'targetAccuracy';

const AssignmentSettingsFields = ({ value, onChange, disabled }: Props) => {
    const { t } = useTranslation();
    const { t: tStudy } = useTranslation('study');

    const set = <K extends keyof AssignmentSettingsDraft>(
        field: K,
        next: AssignmentSettingsDraft[K],
        changed: SettingKey
    ) => onChange({ ...value, [field]: next }, changed);

    const toggleMode = (mode: AssignableStudyMode, checked: boolean) => {
        const modes = checked
            ? ASSIGNABLE_STUDY_MODES.filter(
                  (m) => m === mode || value.modes.includes(m)
              )
            : value.modes.filter((m) => m !== mode);
        set('modes', modes, 'modes');
    };

    const numberField = (key: NumberKey, label: string, help?: string) => {
        const [min, max] = RANGES[key];
        const invalid = parseOptionalInt(value[key], min, max) === 'invalid';
        return (
            <TextField
                label={label}
                value={value[key]}
                onChange={(e) => set(key, e.target.value, key)}
                error={invalid}
                helperText={
                    invalid
                        ? t('classes.assignments.settings.rangeError', {
                              min,
                              max,
                          })
                        : help
                }
                inputProps={{ inputMode: 'numeric', min, max }}
                disabled={disabled}
                size="small"
                fullWidth
            />
        );
    };

    return (
        <Stack spacing={2}>
            <FormControl component="fieldset" disabled={disabled}>
                <FormLabel component="legend">
                    {t('classes.assignments.settings.modes')}
                </FormLabel>
                <FormGroup>
                    {ASSIGNABLE_STUDY_MODES.map((mode) => {
                        const checked = value.modes.includes(mode);
                        return (
                            <FormControlLabel
                                key={mode}
                                control={
                                    <Checkbox
                                        checked={checked}
                                        onChange={(e) =>
                                            toggleMode(mode, e.target.checked)
                                        }
                                        // At least one mode stays allowed.
                                        disabled={
                                            disabled ||
                                            (checked &&
                                                value.modes.length === 1)
                                        }
                                    />
                                }
                                label={modeLabel(mode, tStudy)}
                            />
                        );
                    })}
                </FormGroup>
            </FormControl>
            <FormControlLabel
                control={
                    <Switch
                        checked={value.shuffle}
                        onChange={(e) =>
                            set('shuffle', e.target.checked, 'shuffle')
                        }
                        disabled={disabled}
                    />
                }
                label={t('classes.assignments.settings.shuffle')}
            />
            <FormControlLabel
                control={
                    <Switch
                        checked={value.timerOn}
                        onChange={(e) =>
                            set('timerOn', e.target.checked, 'timePerCard')
                        }
                        disabled={disabled}
                    />
                }
                label={t('classes.assignments.settings.timer')}
            />
            {value.timerOn &&
                numberField(
                    'timePerCard',
                    t('classes.assignments.settings.seconds')
                )}
            {numberField(
                'maxAttempts',
                t('classes.assignments.settings.maxAttempts'),
                t('classes.assignments.settings.maxAttemptsHelp')
            )}
            <FormControlLabel
                control={
                    <Switch
                        checked={value.hideResults}
                        onChange={(e) =>
                            set('hideResults', e.target.checked, 'hideResults')
                        }
                        disabled={disabled}
                    />
                }
                label={t('classes.assignments.settings.hideResults')}
            />
            {numberField(
                'targetAccuracy',
                t('classes.assignments.settings.targetAccuracy'),
                t('classes.assignments.settings.targetHelp')
            )}
            <Alert severity="info">
                {t('classes.assignments.settings.practiceNote')}
            </Alert>
        </Stack>
    );
};

export default AssignmentSettingsFields;
