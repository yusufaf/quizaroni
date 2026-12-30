import { VolumeUp, Star, StarBorder } from '@mui/icons-material';
import { IconButton, Tooltip, Typography } from '@mui/material';
import { memo } from 'react';
import { Card } from 'shared/types';
import { useTranslation } from 'react-i18next';
import { useTheme } from 'theme/useTheme';
import { cardTextProps } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';
import { ViewGridCard, GridCardContent, GridCardSection } from './styles';
import type { CardDisplay } from './useCardDisplay';
import { toggleImportant, type SaveCards } from './useSaveCards';
import CardMedia from 'components/CardMedia/CardMedia';
import { useReadCardAloud } from 'shared/audio/useReadCardAloud';

type Props = {
    card: Card;
    display: CardDisplay;
    saveCards: SaveCards;
};

const ViewStudySetCardGrid = ({ card, display, saveCards }: Props) => {
    const { t } = useTranslation();
    const { muiTheme } = useTheme();
    const readAloud = useReadCardAloud(card, display);
    const { termLabel, definitionLabel, contentOnly } = display;

    return (
        <ViewGridCard
            elevation={6}
            sx={{
                backgroundColor:
                    card.backgroundColor && display.backgroundColorVisible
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
                            {termLabel ?? t('create.term')}
                        </Typography>
                    )}
                    <Typography
                        {...cardTextProps(display, 'term')}
                        sx={{
                            color:
                                card.textColor && display.textColorVisible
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
                            display.textColorVisible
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
                            {definitionLabel ?? t('create.definition')}
                        </Typography>
                    )}
                    <Typography
                        {...cardTextProps(display, 'definition')}
                        sx={{
                            color:
                                card.textColor && display.textColorVisible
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
                            display.textColorVisible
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
                            onClick={() => saveCards(toggleImportant(card))}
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

export default memo(ViewStudySetCardGrid);
