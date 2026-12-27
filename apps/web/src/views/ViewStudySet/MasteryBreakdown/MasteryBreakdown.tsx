import { useId } from 'react';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useMasteryCounts } from 'shared/hooks/useMasteryCounts';
import type { MasteryCounts } from 'shared/utilities/masteryCounts';
import { PASTA_GOLD } from 'shared/theme/pasta';
import type { Card } from 'shared/types';
import { MasteryItem, MasteryList } from '../styles';

type Props = {
    studysetUUID: string;
    // The whole set's cards, whatever tab the set page is on.
    cards: Card[];
};

// The scheduler has no short-term steps, so graded cards skip FSRS's
// learning state: review and learning are shown together as "learning".
const DISPLAY: readonly {
    key: 'new' | 'learning' | 'mastered';
    colour: string;
    count: (c: MasteryCounts) => number;
}[] = [
    { key: 'mastered', colour: 'success.main', count: (c) => c.mastered },
    {
        key: 'learning',
        // Not the accent, which can be the same green as `success`.
        colour: PASTA_GOLD,
        count: (c) => c.learning + c.review,
    },
    { key: 'new', colour: 'other.surface', count: (c) => c.new },
];

const BAR_SX = {
    display: 'flex',
    height: '0.75rem',
    borderRadius: '0.375rem',
    overflow: 'hidden',
    border: '1px solid',
    borderColor: 'text.secondary',
    bgcolor: 'other.surface',
} as const;

const MasteryBreakdown = ({ studysetUUID, cards }: Props) => {
    const { t } = useTranslation('study');
    const labelId = useId();
    const counts = useMasteryCounts(studysetUUID, cards);

    if (counts === 'failed' || cards.length === 0) return null;

    const label = (
        <Typography
            id={labelId}
            variant="overline"
            component="p"
            color="text.secondary"
        >
            {t('mastery.label')}
        </Typography>
    );

    const items = (rows: ((typeof DISPLAY)[number] & { n: number })[]) =>
        rows.map(({ key, colour, n }) => (
            <MasteryItem key={key}>
                <Box
                    aria-hidden
                    sx={{
                        width: '0.75rem',
                        height: '0.75rem',
                        borderRadius: '0.1875rem',
                        border: '1px solid',
                        borderColor: 'text.secondary',
                        bgcolor: colour,
                        flexShrink: 0,
                    }}
                />
                <Typography variant="body2">
                    {t(`mastery.${key}`, { count: n })}
                </Typography>
            </MasteryItem>
        ));

    // Hold the breakdown's height while the counts load, so the content
    // below doesn't jump when they land. The hidden legend wraps like the
    // real one (#530); no count can be wider than the set's card count.
    if (counts === 'loading') {
        return (
            <Box aria-hidden sx={{ mt: '0.75rem' }}>
                {label}
                <Box sx={BAR_SX} />
                <MasteryList sx={{ visibility: 'hidden' }}>
                    {items(DISPLAY.map((row) => ({ ...row, n: cards.length })))}
                </MasteryList>
            </Box>
        );
    }

    const rows = DISPLAY.map((row) => ({ ...row, n: row.count(counts) }));

    return (
        <Box sx={{ mt: '0.75rem' }}>
            {label}
            <Box aria-hidden sx={BAR_SX}>
                {rows
                    .filter(({ n }) => n > 0)
                    .map(({ key, colour, n }) => (
                        <Box key={key} sx={{ flexGrow: n, bgcolor: colour }} />
                    ))}
            </Box>
            {/* role="list": WebKit drops list semantics, and with them the
                label, from a ul with list-style: none. */}
            <MasteryList role="list" aria-labelledby={labelId}>
                {items(rows)}
            </MasteryList>
        </Box>
    );
};

export default MasteryBreakdown;
