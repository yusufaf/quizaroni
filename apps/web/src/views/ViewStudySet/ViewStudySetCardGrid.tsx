import { VolumeUp, Star, StarBorder } from '@mui/icons-material';
import { IconButton, Tooltip, Typography } from '@mui/material';
import { Card, Studyset } from 'shared/types';
import { useTranslation } from 'react-i18next';
import { useTheme } from 'theme/useTheme';
import { DEFAULT_TERMINOLOGY, FORMAT_TERMINOLOGIES } from 'shared/constants';
import { cardTextSx } from 'styles/cardText';
import { ViewGridCard, GridCardContent, GridCardSection } from './styles';
import { useUpdateStudyset } from 'state/api/studysetsAPI';
import CardMedia from 'components/CardMedia/CardMedia';
import { useReadCardAloud } from 'shared/audio/useReadCardAloud';

type Props = {
    card: Card;
    index: number;
    selectedStudyset: Studyset;
};

const ViewStudySetCardGrid = ({ card, index, selectedStudyset }: Props) => {
    const { t } = useTranslation();
    const { muiTheme } = useTheme();
    const readAloud = useReadCardAloud(card);
    const { mutate: updateStudySet } = useUpdateStudyset();
    const { cards, studysetUUID } = selectedStudyset;
    const { customTerminology, terminology, contentOnly } =
        selectedStudyset.metadata;

    const selectedTerminology = terminology ?? DEFAULT_TERMINOLOGY;
    const [terminology1, terminology2] =
        selectedTerminology === FORMAT_TERMINOLOGIES.CUSTOM
            ? (customTerminology?.split('/') ?? [])
            : selectedTerminology.split('/');

    const markCardAsImportant = async () => {
        let updatedCards = [...cards];
        const indexToUpdate = updatedCards.findIndex(
            (value) => value.cardUUID === card.cardUUID
        );
        if (indexToUpdate === -1) return;

        updatedCards[indexToUpdate] = {
            ...card,
            important: !card.important,
        };
        updateStudySet({
            studysetUUID,
            updates: { cards: updatedCards },
            base: selectedStudyset,
        });
    };

    return (
        <ViewGridCard
            elevation={6}
            sx={{
                backgroundColor:
                    card?.backgroundColor &&
                    selectedStudyset?.metadata?.backgroundColorVisible
                        ? card.backgroundColor
                        : undefined,
            }}
        >
            <GridCardContent>
                <GridCardSection>
                    {!contentOnly && (
                        <Typography
                            variant="subtitle2"
                            component="p"
                            color="primary"
                            fontWeight={600}
                        >
                            {terminology1 ?? t('create.term')}
                        </Typography>
                    )}
                    <Typography
                        sx={{
                            color:
                                card?.textColor &&
                                selectedStudyset?.metadata?.textColorVisible
                                    ? card.textColor
                                    : undefined,
                            ...cardTextSx,
                        }}
                    >
                        {card.term}
                    </Typography>
                    <CardMedia
                        files={card.files}
                        side="term"
                        maxHeight="5rem"
                        textColor={
                            selectedStudyset?.metadata?.textColorVisible
                                ? card.textColor || undefined
                                : undefined
                        }
                    />
                </GridCardSection>
                <GridCardSection>
                    {!contentOnly && (
                        <Typography
                            variant="subtitle2"
                            component="p"
                            color="primary"
                            fontWeight={600}
                        >
                            {terminology2 ?? t('create.definition')}
                        </Typography>
                    )}
                    <Typography
                        sx={{
                            color:
                                card?.textColor &&
                                selectedStudyset?.metadata?.textColorVisible
                                    ? card.textColor
                                    : undefined,
                            ...cardTextSx,
                        }}
                    >
                        {card.definition}
                    </Typography>
                    <CardMedia
                        files={card.files}
                        side="definition"
                        maxHeight="5rem"
                        textColor={
                            selectedStudyset?.metadata?.textColorVisible
                                ? card.textColor || undefined
                                : undefined
                        }
                    />
                </GridCardSection>
                <div
                    style={{
                        display: 'flex',
                        gap: '0.5rem',
                        marginTop: 'auto',
                        justifyContent: 'flex-end',
                    }}
                >
                    <Tooltip title={t('viewStudySet.playTts')} placement="top">
                        <IconButton onClick={readAloud} size="small">
                            <VolumeUp fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <Tooltip
                        title={t('viewStudySet.markImportant')}
                        placement="top"
                    >
                        <IconButton
                            aria-label={t('viewStudySet.markImportant')}
                            aria-pressed={!!card.important}
                            onClick={markCardAsImportant}
                            size="small"
                        >
                            {card.important ? (
                                <Star
                                    fontSize="small"
                                    sx={{
                                        color: muiTheme.palette.primary.main,
                                    }}
                                />
                            ) : (
                                <StarBorder fontSize="small" />
                            )}
                        </IconButton>
                    </Tooltip>
                </div>
            </GridCardContent>
        </ViewGridCard>
    );
};

export default ViewStudySetCardGrid;
