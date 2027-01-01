import {
    DragIndicator,
    Forum,
    Star,
    StarBorder,
    VolumeUp,
} from '@mui/icons-material';
import { IconButton, Popover, Tooltip, Typography } from '@mui/material/';
import { createContext, memo, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { useAIChatStore } from 'state/stores/aiChat';
import { BoldTypography, SimpleFlexContainer } from 'styles/AppStyles';
import { cardTextProps } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';
import { Card } from 'shared/types';
import { useTheme } from 'theme/useTheme';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
    CARD_BUTTON_SX,
    CategoryChip,
    CategoryChips,
    ViewCardContainer,
    ViewCardInfo,
    ViewFlashCardActions,
    ViewFlashsetCard,
} from './styles';
import CategoriesPopover from './CategoriesPopover';
import type { CardDisplay } from './useCardDisplay';
import { toggleImportant, type SaveCards } from './useSaveCards';
import CardMedia from 'components/CardMedia/CardMedia';
import { useReadCardAloud } from 'shared/audio/useReadCardAloud';
import CardText from 'components/CardText/CardText';

type Props = {
    card: Card;
    index: number;
    display: CardDisplay;
    aiAllowed: boolean;
    saveCards: SaveCards;
};

type BodyProps = Omit<Props, 'index'> &
    Pick<
        ReturnType<typeof useSortable>,
        'attributes' | 'listeners' | 'isDragging'
    >;

// Through context, because dropping a card far away changes the number of
// every card in between, and this way only their numbers re-render.
const CardIndexContext = createContext(0);
const CardNumber = () => <>{useContext(CardIndexContext) + 1}</>;

const CardBody = memo(function CardBody({
    card,
    display,
    aiAllowed,
    saveCards,
    attributes,
    listeners,
    isDragging,
}: BodyProps) {
    const { muiTheme } = useTheme();
    const { t } = useTranslation(['ai', 'common']);
    const readAloud = useReadCardAloud(card, display);

    const { categories = [] } = card;
    const { termLabel, definitionLabel, cardLabel, contentOnly, indexVisible } =
        display;

    /**
     * Opens the AI panel in Explain mode focused on this specific card.
     */
    const explainWithAI = () => {
        // Not a subscription: the store changes on every streamed chunk (#414).
        const { setOpen, setMode, setQueuedPrompt } = useAIChatStore.getState();
        setOpen(true);
        setMode('explain');
        setQueuedPrompt({
            content: `Explain this flashcard in depth:\nTerm: "${card.term}"\nDefinition: "${card.definition}"`,
            mode: 'explain',
            cardContext: { term: card.term, definition: card.definition },
        });
    };

    return (
        <ViewFlashsetCard
            sx={{
                backgroundColor:
                    card.backgroundColor && display.backgroundColorVisible
                        ? card.backgroundColor
                        : undefined,
            }}
        >
            {!contentOnly && (
                <SimpleFlexContainer style={{ flexWrap: 'wrap' }}>
                    {indexVisible && (
                        <BoldTypography variant="h6" component="h3">
                            {cardLabel} <CardNumber />
                        </BoldTypography>
                    )}
                    <CategoryChips hasIndex={indexVisible}>
                        {categories.length > 3 ? (
                            <CategoriesPopover categories={categories} />
                        ) : (
                            <>
                                {categories.map(
                                    (category: string, index: number) => (
                                        <CategoryChip
                                            key={index}
                                            label={category}
                                            variant="outlined"
                                            title={category}
                                        />
                                    )
                                )}
                            </>
                        )}
                    </CategoryChips>
                    <ViewFlashCardActions>
                        <Tooltip title="Drag to reorder" placement="top">
                            <IconButton
                                {...attributes}
                                {...listeners}
                                sx={{
                                    ...CARD_BUTTON_SX,
                                    cursor: isDragging ? 'grabbing' : 'grab',
                                }}
                            >
                                <DragIndicator />
                            </IconButton>
                        </Tooltip>
                        <Tooltip
                            title={t('common:viewStudySet.playTts')}
                            placement="top"
                        >
                            <IconButton
                                onClick={readAloud}
                                sx={CARD_BUTTON_SX}
                            >
                                <VolumeUp />
                            </IconButton>
                        </Tooltip>
                        {aiAllowed && (
                            <Tooltip
                                title={t('aiChat.actions.explainCard')}
                                placement="top"
                            >
                                <IconButton
                                    onClick={explainWithAI}
                                    sx={CARD_BUTTON_SX}
                                >
                                    <Forum />
                                </IconButton>
                            </Tooltip>
                        )}
                        <Tooltip
                            title={t('common:viewStudySet.markImportant')}
                            placement="top"
                        >
                            <IconButton
                                aria-label={t(
                                    'common:viewStudySet.markImportant'
                                )}
                                aria-pressed={!!card.important}
                                onClick={() => saveCards(toggleImportant(card))}
                                sx={CARD_BUTTON_SX}
                            >
                                {card.important ? (
                                    <Star
                                        sx={{
                                            color: muiTheme.palette.primary
                                                .main,
                                        }}
                                    />
                                ) : (
                                    <StarBorder />
                                )}
                            </IconButton>
                        </Tooltip>
                    </ViewFlashCardActions>
                </SimpleFlexContainer>
            )}
            <ViewCardContainer>
                <ViewCardInfo>
                    {!contentOnly && (
                        <Typography
                            variant="body2"
                            component="p"
                            color="text.secondary"
                        >
                            {termLabel ?? t('common:create.term')}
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
                        <CardText text={card.term} />
                    </Typography>
                    <CardMedia
                        files={card.files}
                        side="term"
                        maxHeight="7rem"
                        textColor={
                            display.textColorVisible
                                ? card.textColor || undefined
                                : undefined
                        }
                    />
                </ViewCardInfo>
                <ViewCardInfo>
                    {!contentOnly && (
                        <Typography
                            variant="body2"
                            component="p"
                            color="text.secondary"
                        >
                            {definitionLabel ?? t('common:create.definition')}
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
                        <CardText text={card.definition} />
                    </Typography>
                    <CardMedia
                        files={card.files}
                        side="definition"
                        maxHeight="7rem"
                        textColor={
                            display.textColorVisible
                                ? card.textColor || undefined
                                : undefined
                        }
                    />
                </ViewCardInfo>
            </ViewCardContainer>
        </ViewFlashsetCard>
    );
});

/**
 * Every sortable card re-renders whenever a drag starts, passes another card
 * or ends. This wrapper takes those renders, so the card's body doesn't.
 */
const ViewStudySetCard = ({ index, ...body }: Props) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: body.card.cardUUID });

    const sortableStyle = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    return (
        <div ref={setNodeRef} style={sortableStyle}>
            <CardIndexContext.Provider value={index}>
                <CardBody
                    {...body}
                    attributes={attributes}
                    listeners={listeners}
                    isDragging={isDragging}
                />
            </CardIndexContext.Provider>
        </div>
    );
};

export default memo(ViewStudySetCard);
