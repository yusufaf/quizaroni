import { Studyset } from 'shared/types';
import { StyledDialog, StyledDialogContent } from './styles';
import { FlexColumn } from 'styles/AppStyles';
import FormatTerminologies from './FormatTerminologies';
import LabelTerminologies from './LabelTerminologies';
import {
    CARD_COUNT_VISIBILITY_OPTIONS,
    CARD_INDEX_VISIBILITY_OPTIONS,
    NOTES_DRAWER_INITIAL_APPEARANCE_OPTIONS,
    NOTES_DRAWER_POSITIONS_OPTIONS,
    SET_METADATA_FIELDS,
} from 'shared/constants';
import { useUpdateStudyset } from 'state/api/studysetsAPI';
import SetLanguageSelects from 'components/SetLanguageSelects/SetLanguageSelects';
import SettingsToggle from 'components/SettingsToggle/SettingsToggle';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { FormControl, FormLabel, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

type Props = {
    open: boolean;
    onClose: () => void;
    studyset: Studyset | undefined;
};
const StudysetSettings = ({ open, onClose, studyset }: Props) => {
    const { t } = useTranslation();
    const { mutate: updateStudySet } = useUpdateStudyset();

    const onOff = [false, true].map((value) => {
        const label = t(value ? 'status.enabled' : 'status.disabled');
        return { value, label, ariaLabel: label };
    });

    const handleSettingToggleChange = (
        _event: React.MouseEvent<HTMLElement, MouseEvent>,
        value: any,
        property?: string
    ) => {
        if (!property) {
            return;
        }
        updateStudySet({
            studysetUUID: studyset?.studysetUUID ?? '',
            updates: {
                [property]: value,
            },
            isMetadataUpdate: true,
        });
    };

    return (
        <StyledDialog open={open} onClose={onClose} fullWidth maxWidth="lg">
            <StandardDialogTitle
                title={t('studysetSettings.title')}
                onClose={onClose}
            />
            <StyledDialogContent>
                <FormatTerminologies studyset={studyset} />
                <LabelTerminologies studyset={studyset} />
                <div>
                    <Typography
                        component="h3"
                        color="text.secondary"
                        sx={{
                            fontWeight: 'bold',
                            fontSize: '1.125rem',
                            mb: '1rem',
                        }}
                    >
                        {t('setLanguages.title')}
                    </Typography>
                    <SetLanguageSelects
                        languages={studyset?.metadata ?? {}}
                        onChange={(updates) =>
                            updateStudySet({
                                studysetUUID: studyset?.studysetUUID ?? '',
                                updates,
                                isMetadataUpdate: true,
                            })
                        }
                    />
                </div>
                <FormControl>
                    <FormLabel
                        sx={{ fontWeight: 'bold', fontSize: '1.125rem' }}
                    >
                        {t('studysetSettings.cards')}
                    </FormLabel>
                    <FlexColumn style={{ gap: '1rem', marginTop: '0.5rem' }}>
                        <SettingsToggle
                            label={t('studysetSettings.showCardCount')}
                            help={t('studysetSettings.help.showCardCount')}
                            options={CARD_COUNT_VISIBILITY_OPTIONS}
                            selectedValue={studyset?.metadata?.cardCountVisible}
                            property="cardCountVisible"
                            onChange={handleSettingToggleChange}
                        />
                        <SettingsToggle
                            label={t('studysetSettings.showCardIndex')}
                            help={t('studysetSettings.help.showCardIndex')}
                            options={CARD_INDEX_VISIBILITY_OPTIONS}
                            // Shown until hidden, like the cards themselves.
                            selectedValue={
                                studyset?.metadata?.cardIndexVisible ?? true
                            }
                            property="cardIndexVisible"
                            onChange={handleSettingToggleChange}
                        />
                        <SettingsToggle
                            label={t('viewStudySet.textColor')}
                            help={t('viewStudySet.textColorDescription')}
                            options={onOff}
                            selectedValue={
                                studyset?.metadata?.textColorVisible ?? false
                            }
                            property={SET_METADATA_FIELDS.TEXT}
                            onChange={handleSettingToggleChange}
                        />
                        <SettingsToggle
                            label={t('viewStudySet.backgroundColor')}
                            help={t('viewStudySet.backgroundColorDescription')}
                            options={onOff}
                            selectedValue={
                                studyset?.metadata?.backgroundColorVisible ??
                                false
                            }
                            property={SET_METADATA_FIELDS.BACKGROUND}
                            onChange={handleSettingToggleChange}
                        />
                        <SettingsToggle
                            label={t('viewStudySet.contentOnly')}
                            help={t('viewStudySet.contentOnlyDescription')}
                            options={onOff}
                            selectedValue={
                                studyset?.metadata?.contentOnly ?? false
                            }
                            property={SET_METADATA_FIELDS.CONTENT_ONLY}
                            onChange={handleSettingToggleChange}
                        />
                    </FlexColumn>
                </FormControl>
                <FormControl>
                    <FormLabel
                        sx={{ fontWeight: 'bold', fontSize: '1.125rem' }}
                    >
                        {t('studysetSettings.notes')}
                    </FormLabel>
                    <FlexColumn style={{ gap: '1rem', marginTop: '0.5rem' }}>
                        <SettingsToggle
                            label={t('studysetSettings.notesDrawerAlignment')}
                            help={t(
                                'studysetSettings.help.notesDrawerAlignment'
                            )}
                            options={NOTES_DRAWER_POSITIONS_OPTIONS}
                            selectedValue={
                                studyset?.metadata?.notesDrawerPosition
                            }
                            property="notesDrawerPosition"
                            onChange={handleSettingToggleChange}
                        />
                        <SettingsToggle
                            label={t(
                                'studysetSettings.notesDrawerInitialAppearance'
                            )}
                            help={t(
                                'studysetSettings.help.notesDrawerInitialAppearance'
                            )}
                            options={NOTES_DRAWER_INITIAL_APPEARANCE_OPTIONS}
                            selectedValue={
                                studyset?.metadata?.notesDrawerInitial
                            }
                            property="notesDrawerInitial"
                            onChange={handleSettingToggleChange}
                        />
                    </FlexColumn>
                </FormControl>
            </StyledDialogContent>
        </StyledDialog>
    );
};

export default StudysetSettings;
