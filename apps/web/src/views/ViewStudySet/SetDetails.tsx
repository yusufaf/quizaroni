import { LocalOffer } from '@mui/icons-material';
import { Button, Chip, Skeleton, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import SetCredit from 'components/SetCredit/SetCredit';
import type { Studyset } from 'shared/types';
import SetChapterLink from 'views/Textbooks/SetChapterLink';
import ClampedText from './ClampedText';
import { DetailsRow, LabelsRow, SetDetailsSection } from './styles';

type Props = {
    studyset: Studyset;
    isLoading: boolean;
    // Whether to say why this set has no AI assistant.
    showAIOff: boolean;
    onManageLabels: () => void;
};

/** What a set is about and where it comes from. */
const SetDetails = ({
    studyset,
    isLoading,
    showAIOff,
    onManageLabels,
}: Props) => {
    const { t } = useTranslation();
    const { description, username, labels = [], credits } = studyset;

    return (
        <SetDetailsSection>
            <DetailsRow>
                {isLoading ? (
                    <Typography component="p">
                        <Skeleton width="14rem" />
                    </Typography>
                ) : (
                    description?.trim() && (
                        <ClampedText
                            text={description}
                            sx={{ maxWidth: '40rem', minWidth: 0 }}
                        />
                    )
                )}
                {(isLoading || username) && (
                    <Typography
                        component="p"
                        color="text.secondary"
                        sx={{ overflowWrap: 'anywhere' }}
                    >
                        {isLoading ? (
                            <Skeleton width="9rem" />
                        ) : (
                            t('viewStudySet.createdBy', { username })
                        )}
                    </Typography>
                )}
                <LabelsRow>
                    {labels.map((label, index) => (
                        <Chip key={index} label={label} variant="outlined" />
                    ))}
                    <Button
                        color="inherit"
                        startIcon={<LocalOffer />}
                        onClick={onManageLabels}
                        sx={{
                            minHeight: '2.75rem',
                            // Without labels, its icon lines up with the text.
                            ml: labels.length === 0 ? '-0.25rem' : 0,
                        }}
                    >
                        <span className="label">
                            {t('viewStudySet.manageLabels')}
                        </span>
                    </Button>
                </LabelsRow>
            </DetailsRow>
            <SetChapterLink studyset={studyset} />
            <SetCredit credits={credits} />
            {showAIOff && (
                <Typography variant="body2" color="text.secondary">
                    {t('setCredit.aiOff')}
                </Typography>
            )}
        </SetDetailsSection>
    );
};

export default SetDetails;
