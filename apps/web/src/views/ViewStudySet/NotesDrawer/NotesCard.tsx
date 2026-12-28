import {
    Add as AddIcon,
    ExpandMore as ExpandMoreIcon,
    StickyNote2 as NoteIcon,
} from '@mui/icons-material';
import { LoadingButton } from '@mui/lab';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Box,
    Chip,
    Divider,
    Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import useGradualKeys from 'hooks/useGradualKeys';
import {
    type ComponentProps,
    createContext,
    memo,
    useContext,
    useDeferredValue,
    useId,
    useMemo,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Card, OpenCardNotes, UUID } from 'shared/types';
import { cardKeys } from 'shared/utilities/cardKeys';
import { BoldTypography } from 'styles/AppStyles';
import NotesList from './NotesList';
import { CardPreviewText, EmptyStateBox } from './styles';

export type NotesRow = { card: Card; cardNumber: number };

type SharedProps = {
    studysetUUID: UUID;
    editKey: string;
    sortBy: string;
    sortDirection: string;
    isCreating: boolean;
    onToggle: (cardUUID: UUID, isExpanded: boolean) => void;
    onEditToggle: (noteUUID: UUID) => void;
    onEditBlur: ComponentProps<typeof NotesList>['handleEditNoteBlur'];
    onCreate: (cardUUID: UUID) => void;
};

type CardProps = SharedProps & { card: Card; expanded: boolean };

type ListProps = SharedProps & {
    rows: NotesRow[];
    openNotes: OpenCardNotes;
};

// Through context, because moving a card changes the number of every card it
// passes, and this way only their numbers re-render.
const CardNumberContext = createContext(0);
const CardNumber = () => {
    const { t } = useTranslation();
    return (
        <>{t('notesDrawer.card', { index: useContext(CardNumberContext) })}</>
    );
};

const NotesCard = memo(function NotesCard({
    card,
    studysetUUID,
    expanded,
    editKey,
    sortBy,
    sortDirection,
    isCreating,
    onToggle,
    onEditToggle,
    onEditBlur,
    onCreate,
}: CardProps) {
    const { t } = useTranslation();
    const contentId = useId();
    const { cardUUID, term, definition } = card;
    const noteCount = card.notes.length;

    const sortedCard = useMemo(() => {
        const notes = [...card.notes];
        const direction = sortDirection === 'asc' ? 1 : -1;
        if (sortBy === 'alphabetical') {
            notes.sort((a, b) => direction * a.text.localeCompare(b.text));
        } else if (sortBy === 'date') {
            const time = (createdAt?: string) =>
                createdAt ? new Date(createdAt).getTime() : 0;
            notes.sort(
                (a, b) => direction * (time(a.createdAt) - time(b.createdAt))
            );
        }
        // cardOrder doesn't need sorting (preserves original order)
        return { ...card, notes };
    }, [card, sortBy, sortDirection]);

    return (
        <Accordion
            expanded={expanded}
            onChange={(_event, isExpanded) => onToggle(cardUUID, isExpanded)}
            slotProps={{
                transition: {
                    unmountOnExit: true,
                },
            }}
            sx={{
                mb: '0.75rem',
                borderRadius: '0.5rem !important',
                '&:before': { display: 'none' },
                boxShadow: '0 0.125rem 0.375rem rgba(0,0,0,0.1)',
                '&.Mui-expanded': {
                    boxShadow: (theme) =>
                        `0 0.25rem 0.75rem ${alpha(theme.palette.primary.main, 0.15)}`,
                },
            }}
        >
            <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                aria-controls={contentId}
                sx={{
                    minHeight: '4rem !important',
                    '& .MuiAccordionSummary-content': {
                        my: '0.75rem',
                        overflow: 'hidden',
                        flexDirection: 'column',
                        gap: '0.25rem',
                    },
                    '& .MuiAccordionSummary-content.Mui-expanded': {
                        my: '0.75rem',
                    },
                }}
            >
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        mb: '0.25rem',
                        flexShrink: 0,
                    }}
                >
                    <BoldTypography
                        variant="subtitle1"
                        component="h3"
                        sx={{
                            fontSize: '0.875rem',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        <CardNumber />
                    </BoldTypography>
                    {noteCount > 0 && (
                        <Chip
                            label={t('notesDrawer.noteCount', {
                                count: noteCount,
                            })}
                            size="small"
                            sx={{
                                height: '1.25rem',
                                fontSize: '0.75rem',
                                bgcolor: 'other.accentFill.main',
                                color: 'other.accentFill.contrastText',
                                fontWeight: 600,
                                flexShrink: 0,
                            }}
                        />
                    )}
                </Box>
                <CardPreviewText variant="body2">
                    {term || t('notesDrawer.noTerm')}
                </CardPreviewText>
                <CardPreviewText
                    variant="caption"
                    sx={{
                        fontStyle: 'italic',
                    }}
                >
                    {definition || t('notesDrawer.noDefinition')}
                </CardPreviewText>
            </AccordionSummary>
            <AccordionDetails sx={{ pt: 0 }}>
                {noteCount === 0 ? (
                    <EmptyStateBox>
                        <NoteIcon
                            sx={{
                                fontSize: '2rem',
                                opacity: 0.3,
                                mb: '0.5rem',
                            }}
                        />
                        <Typography variant="body2" color="text.secondary">
                            {t('notesDrawer.noNotesYet')}
                        </Typography>
                    </EmptyStateBox>
                ) : (
                    <>
                        <NotesList
                            card={sortedCard}
                            currentEditKey={editKey}
                            handleEditNoteBlur={onEditBlur}
                            handleEditingNoteToggle={onEditToggle}
                            studysetUUID={studysetUUID}
                        />
                        <Divider
                            sx={{
                                width: '100%',
                                margin: '1rem 0',
                            }}
                        />
                    </>
                )}
                <LoadingButton
                    loading={isCreating}
                    startIcon={<AddIcon />}
                    variant="outlined"
                    onClick={() => onCreate(cardUUID)}
                    sx={{
                        width: '100%',
                    }}
                >
                    {t('notesDrawer.addNote')}
                </LoadingButton>
            </AccordionDetails>
        </Accordion>
    );
});

/**
 * One row per card, mounted in batches. What is mounted is tracked here, not in the
 * drawer, so it starts over each time the panel opens.
 */
export const NotesCardList = memo(function NotesCardList({
    rows,
    openNotes,
    editKey,
    isCreating,
    ...shared
}: ListProps) {
    const deferredRows = useDeferredValue(rows);
    const keys = useMemo(
        () => cardKeys(deferredRows.map(({ card }) => card)),
        [deferredRows]
    );
    const shown = useGradualKeys(keys);
    // A search opens every match, so open those in steps too.
    const openKeys = useMemo(
        () =>
            keys.filter((_, i) =>
                openNotes.has(deferredRows[i]!.card.cardUUID)
            ),
        [keys, deferredRows, openNotes]
    );
    const opened = useGradualKeys(openKeys);

    return deferredRows.map(({ card, cardNumber }, i) => {
        if (!shown.has(keys[i]!)) return null;
        const expanded = opened.has(keys[i]!);
        return (
            <CardNumberContext.Provider key={keys[i]} value={cardNumber}>
                <NotesCard
                    {...shared}
                    card={card}
                    expanded={expanded}
                    // Only an open row shows these, so the others keep the
                    // same props.
                    editKey={expanded ? editKey : ''}
                    isCreating={expanded && isCreating}
                />
            </CardNumberContext.Provider>
        );
    });
});
