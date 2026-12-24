import {
    Box,
    Checkbox,
    FormControlLabel,
    MenuItem,
    TextField,
    Typography,
} from '@mui/material/';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

type Props = {
    kind: 'decks' | 'sets';
    decks: { name: string; count: number }[];
    included: boolean[];
    onToggle: (index: number) => void;
    onToggleAll: (next: boolean) => void;
    merge: boolean;
    onMergeChange: (next: boolean) => void;
    shown: number;
    onShow: (index: number) => void;
};

// The decks of an Anki package, or the sets of an account download: which to
// import, whether to merge decks into one set, and which one the table below
// shows.
const ImportDeckPicker = ({
    kind,
    decks,
    included,
    onToggle,
    onToggleAll,
    merge,
    onMergeChange,
    shown,
    onShow,
}: Props) => {
    const { t } = useTranslation();
    const headingId = useId();
    const isSets = kind === 'sets';
    const includedCount = included.filter(Boolean).length;

    return (
        <Box
            component="section"
            aria-labelledby={headingId}
            sx={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
        >
            <Typography id={headingId} component="h3" variant="subtitle2">
                {t(isSets ? 'import.setsHeading' : 'import.decksHeading')}
            </Typography>
            {isSets && (
                <FormControlLabel
                    control={
                        <Checkbox
                            size="small"
                            checked={includedCount === decks.length}
                            indeterminate={
                                includedCount > 0 &&
                                includedCount < decks.length
                            }
                            onChange={(e) => onToggleAll(e.target.checked)}
                        />
                    }
                    label={t('import.selectAllSets')}
                />
            )}
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {decks.map((deck, index) => (
                    <li key={`${index}-${deck.name}`}>
                        <FormControlLabel
                            control={
                                <Checkbox
                                    size="small"
                                    checked={included[index] ?? false}
                                    onChange={() => onToggle(index)}
                                />
                            }
                            label={`${deck.name} (${t('create.cardCount', {
                                count: deck.count,
                            })})`}
                            sx={{ overflowWrap: 'anywhere' }}
                        />
                    </li>
                ))}
            </Box>
            {!isSets && (
                <FormControlLabel
                    control={
                        <Checkbox
                            size="small"
                            checked={merge}
                            onChange={(e) => onMergeChange(e.target.checked)}
                        />
                    }
                    label={t('import.mergeDecks')}
                />
            )}
            <TextField
                select
                size="small"
                label={t(
                    isSets ? 'import.setToPreview' : 'import.deckToPreview'
                )}
                value={shown}
                onChange={(e) => onShow(Number(e.target.value))}
                sx={{ maxWidth: '24rem' }}
            >
                {decks.map((deck, index) => (
                    <MenuItem key={`${index}-${deck.name}`} value={index}>
                        {deck.name}
                    </MenuItem>
                ))}
            </TextField>
        </Box>
    );
};

export default ImportDeckPicker;
