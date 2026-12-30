import type { SetLanguages } from '@quizaroni/shared-types';
import { ArrowBack, Create } from '@mui/icons-material';
import {
    Box,
    Button,
    Autocomplete,
    TextField,
    Chip,
    FormHelperText,
} from '@mui/material';
import { BoldTypography } from 'styles/AppStyles';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import SetLanguageSelects from 'components/SetLanguageSelects/SetLanguageSelects';
import HeaderAdvancedSection from './HeaderAdvancedSection';
import {
    CreateSetInputsContainer,
    CreateSetPaper,
    DescriptionInput,
    HeaderContainer,
    HeaderLeft,
    HeaderRight,
    TitleInput,
    BackToViewButton,
} from './CreateSetStyles';
import { useNavigate, useParams } from 'react-router-dom';
import { useGetUser } from 'state/api/usersAPI';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';

type Props = {
    advancedSectionProps: any;
    saveChanges: () => void;
    mainButtonDisabled: boolean;
    showSaveDisabledReason: boolean;
    description: string;
    labels: string[];
    languages: SetLanguages;
    onDescriptionChange: any;
    onLabelsChange: (labels: string[]) => void;
    onLanguagesChange: (changed: SetLanguages) => void;
    onTitleChange: any;
    title: string;
};

// Trimmed, so "Bio " cannot be saved beside "Bio"; no blanks or repeats.
const cleanLabels = (labels: string[]) => [
    ...new Set(labels.map((label) => label.trim()).filter(Boolean)),
];

const CreateSetHeader = ({
    advancedSectionProps,
    description,
    labels: selectedLabels,
    languages,
    mainButtonDisabled,
    onDescriptionChange,
    onLabelsChange,
    onLanguagesChange,
    onTitleChange,
    saveChanges,
    showSaveDisabledReason,
    title,
}: Props) => {
    const navigate = useNavigate();
    const { id: studySetUUID } = useParams();
    const { t } = useTranslation();

    const {
        data: {
            user: { labels: userLabels = [] } = {},
        } = DEFAULT_USER_RESPONSE,
    } = useGetUser();

    const saveDisabledReasonId = showSaveDisabledReason
        ? 'create-save-disabled-reason'
        : undefined;

    const handleBack = () => {
        navigate(studySetUUID ? `/view/${studySetUUID}` : '/');
    };

    return (
        <CreateSetPaper elevation={6}>
            <HeaderContainer>
                <HeaderLeft>
                    <BackToViewButton
                        onClick={handleBack}
                        startIcon={<ArrowBack color="primary" />}
                    >
                        {studySetUUID
                            ? t('create.backToViewing')
                            : t('create.backToHome')}
                    </BackToViewButton>
                    <BoldTypography variant="h5" component="h1">
                        {studySetUUID
                            ? t('create.editYourStudySet')
                            : t('nav.createStudySet')}
                    </BoldTypography>
                    <CreateSetInputsContainer>
                        <div>
                            <BoldTypography
                                variant="subtitle1"
                                component="p"
                                id="create-set-title-label"
                            >
                                {t('create.title')}
                                <Box
                                    component="span"
                                    aria-hidden="true"
                                    sx={{
                                        color: 'primary.main',
                                        marginLeft: '4px',
                                    }}
                                >
                                    *
                                </Box>
                            </BoldTypography>
                            <TitleInput
                                id="create-set-title"
                                required
                                inputProps={{
                                    'aria-labelledby': 'create-set-title-label',
                                    'aria-describedby': saveDisabledReasonId,
                                    'aria-required': true,
                                }}
                                variant="standard"
                                placeholder={t('create.enterTitle')}
                                value={title}
                                onChange={onTitleChange}
                                size="small"
                            />
                        </div>
                        <div>
                            <BoldTypography
                                variant="subtitle1"
                                component="p"
                                id="create-set-description-label"
                            >
                                {t('create.description')}
                            </BoldTypography>
                            <DescriptionInput
                                id="create-set-description"
                                inputProps={{
                                    'aria-labelledby':
                                        'create-set-description-label',
                                }}
                                variant="outlined"
                                placeholder={t('create.enterDescription')}
                                value={description}
                                onChange={onDescriptionChange}
                                multiline
                                rows={3}
                            />
                        </div>
                        <div>
                            <BoldTypography
                                variant="subtitle1"
                                component="p"
                                id="create-set-labels-label"
                            >
                                {t('create.labels')}
                            </BoldTypography>
                            <Autocomplete
                                multiple
                                freeSolo
                                options={cleanLabels(userLabels)}
                                value={selectedLabels}
                                onChange={(_event, newValue) => {
                                    const cleanedLabels = cleanLabels(newValue);
                                    if (cleanedLabels.length > 10) {
                                        toast.warning(
                                            t('create.labelsSoftLimitWarning'),
                                            {
                                                toastId:
                                                    'create-labels-soft-limit',
                                            }
                                        );
                                    }
                                    onLabelsChange(cleanedLabels);
                                }}
                                renderTags={(value, getTagProps) =>
                                    value.map((option, index) => (
                                        <Chip
                                            label={option}
                                            size="small"
                                            {...getTagProps({ index })}
                                            key={index}
                                        />
                                    ))
                                }
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        inputProps={{
                                            ...params.inputProps,
                                            'aria-labelledby':
                                                'create-set-labels-label',
                                        }}
                                        variant="outlined"
                                        placeholder={
                                            selectedLabels.length === 0
                                                ? t(
                                                      'create.addLabelsPlaceholder'
                                                  )
                                                : ''
                                        }
                                        size="small"
                                    />
                                )}
                                sx={{ width: '100%', maxWidth: '40rem' }}
                            />
                            <FormHelperText sx={{ ml: 0.5 }}>
                                {t('create.labelsHint', {
                                    defaultValue:
                                        'Select existing labels or type a new one and press Enter',
                                })}
                            </FormHelperText>
                        </div>
                        <SetLanguageSelects
                            languages={languages}
                            onChange={onLanguagesChange}
                        />
                    </CreateSetInputsContainer>
                </HeaderLeft>
                <HeaderRight>
                    <Button
                        variant="contained"
                        onClick={() => saveChanges()}
                        size="large"
                        disabled={mainButtonDisabled}
                        aria-describedby={saveDisabledReasonId}
                        startIcon={<Create />}
                    >
                        {t('create.saveChanges')}
                    </Button>
                    {showSaveDisabledReason && (
                        <FormHelperText id={saveDisabledReasonId}>
                            {t('create.saveDisabledReason')}
                        </FormHelperText>
                    )}
                    <HeaderAdvancedSection {...advancedSectionProps} />
                </HeaderRight>
            </HeaderContainer>
        </CreateSetPaper>
    );
};

export default CreateSetHeader;
