import { useId } from 'react';
import {
    Box,
    Checkbox,
    Chip,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Tooltip,
    Typography,
} from '@mui/material/';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import { Card } from 'shared/types';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { CardMedia, ImportMedia } from 'shared/utilities/ankiMedia';
import { DuplicateMatch } from 'shared/utilities/duplicateCards';

// Cap the rendered rows so a large .apkg import (thousands of notes) can't
// stall the DOM with one row per card. Every card past the cap stays
// selected and is still imported — only the *preview* is truncated.
export const PREVIEW_ROW_LIMIT = 200;

type Props = {
    cards: Card[];
    selected: boolean[];
    duplicateMatches: (DuplicateMatch | null)[];
    existingCards: Card[];
    /** The images and audio each card will get. */
    media?: ImportMedia['files'];
    onToggle: (index: number) => void;
    onToggleAll: (next: boolean) => void;
    // On a page, where the flags' colours don't have enough contrast with the
    // page's own background.
    onPage?: boolean;
};

const MediaNames = ({
    media,
    side,
}: {
    media: CardMedia[];
    side: CardMedia['side'];
}) => {
    const names = media
        .filter((entry) => entry.side === side)
        .map(({ file }) => file.name)
        .join(', ');
    if (!names) return null;
    return (
        <Typography
            component="div"
            variant="caption"
            color="text.secondary"
            noWrap
            title={names}
        >
            {names}
        </Typography>
    );
};

const ImportPreviewTable = ({
    cards,
    selected,
    duplicateMatches,
    existingCards,
    media,
    onToggle,
    onToggleAll,
    onPage,
}: Props) => {
    const { t } = useTranslation();
    const baseId = useId();
    const visibleCards = cards.slice(0, PREVIEW_ROW_LIMIT);
    const selectedCount = selected.filter(Boolean).length;
    const allSelected = selectedCount === cards.length && cards.length > 0;
    const someSelected = selectedCount > 0 && !allSelected;

    return (
        <Box>
            <TableContainer
                sx={{
                    // Contains the rows' VisuallyHidden text, which would
                    // otherwise stretch the dialog's own scroll area.
                    position: 'relative',
                    maxHeight: '20rem',
                    border: '1px solid',
                    borderColor: 'divider',
                    borderRadius: '0.25rem',
                    bgcolor: onPage ? 'background.paper' : undefined,
                }}
            >
                <Table size="small" stickyHeader>
                    <TableHead>
                        <TableRow>
                            <TableCell padding="checkbox">
                                <Checkbox
                                    size="small"
                                    checked={allSelected}
                                    indeterminate={someSelected}
                                    onChange={(e) =>
                                        onToggleAll(e.target.checked)
                                    }
                                    inputProps={{
                                        'aria-label': t(
                                            'create.previewSelectAll'
                                        ),
                                    }}
                                />
                            </TableCell>
                            <TableCell>{t('create.previewColTerm')}</TableCell>
                            <TableCell>
                                {t('create.previewColDefinition')}
                            </TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {visibleCards.map((card, index) => {
                            const match = duplicateMatches[index];
                            const cardMedia = media?.get(card.cardUUID) ?? [];
                            const duplicateId = `${baseId}-duplicate-${index}`;
                            return (
                                <TableRow
                                    key={card.cardUUID ?? index}
                                    hover
                                    selected={selected[index]}
                                >
                                    <TableCell padding="checkbox">
                                        <Checkbox
                                            size="small"
                                            checked={selected[index] ?? false}
                                            onChange={() => onToggle(index)}
                                            inputProps={{
                                                'aria-label': t(
                                                    'create.previewSelectCard',
                                                    {
                                                        term:
                                                            card.term ||
                                                            card.definition ||
                                                            cardMedia[0]?.file
                                                                .name,
                                                    }
                                                ),
                                                'aria-describedby': match
                                                    ? duplicateId
                                                    : undefined,
                                            }}
                                        />
                                    </TableCell>
                                    <TableCell sx={{ maxWidth: '12rem' }}>
                                        <Box
                                            sx={{
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                            }}
                                            title={card.term}
                                        >
                                            {card.term}
                                        </Box>
                                        <MediaNames
                                            media={cardMedia}
                                            side="term"
                                        />
                                        {match && (
                                            <Box
                                                id={duplicateId}
                                                sx={{ mt: '0.25rem' }}
                                            >
                                                <DuplicateChip
                                                    match={match}
                                                    cards={cards}
                                                    existingCards={
                                                        existingCards
                                                    }
                                                    t={t}
                                                />
                                            </Box>
                                        )}
                                    </TableCell>
                                    <TableCell
                                        sx={{
                                            maxWidth: '20rem',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                        }}
                                        title={card.definition}
                                    >
                                        {card.definition}
                                        <MediaNames
                                            media={cardMedia}
                                            side="definition"
                                        />
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </TableContainer>
            {cards.length > PREVIEW_ROW_LIMIT && (
                <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: 'block', mt: '0.5rem' }}
                >
                    {t('create.previewTruncated', {
                        count: PREVIEW_ROW_LIMIT,
                        total: cards.length,
                    })}
                </Typography>
            )}
        </Box>
    );
};

type DuplicateChipProps = {
    match: DuplicateMatch;
    cards: Card[];
    existingCards: Card[];
    t: TFunction;
};

const DuplicateChip = ({
    match,
    cards,
    existingCards,
    t,
}: DuplicateChipProps) => {
    const row = match.matchIndex + 1;
    const matchedTerm =
        match.source === 'existing'
            ? existingCards[match.matchIndex]?.term
            : cards[match.matchIndex]?.term;

    let label: string;
    if (match.autoDeselect) {
        label =
            match.source === 'batch'
                ? t('create.previewDuplicateInBatch', { row })
                : t('create.previewDuplicate');
    } else if (match.kind === 'reversed') {
        label = t('create.previewReversedDuplicate');
    } else {
        label = t('create.previewPossibleDuplicate');
    }
    const details =
        match.source === 'batch'
            ? t('create.previewMatchesRow', { row })
            : t('create.previewMatchesCard', { term: matchedTerm ?? '' });

    return (
        <>
            <Tooltip title={details} describeChild>
                <Chip
                    label={label}
                    size="small"
                    variant="outlined"
                    color={match.autoDeselect ? 'default' : 'warning'}
                />
            </Tooltip>
            <VisuallyHidden>{details}</VisuallyHidden>
        </>
    );
};

export default ImportPreviewTable;
