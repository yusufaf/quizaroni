import { useId, useRef, useState } from 'react';
import { Add, ArrowDownward, ArrowUpward, Close } from '@mui/icons-material';
import {
    Autocomplete,
    Box,
    IconButton,
    InputAdornment,
    TextField,
    Typography,
} from '@mui/material';
import { PROFILE_PINNED_MAX } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';

export type PickableSet = { studysetUUID: string; title: string };

type Props = {
    /** The person's public sets. */
    sets: PickableSet[];
    value: string[];
    onChange: (value: string[]) => void;
};

/** Up to three sets in order, by buttons so that no dragging is needed. */
const TrophyCasePicker = ({ sets, value, onChange }: Props) => {
    const { t } = useTranslation(['publicProfile', 'explore']);
    const headingId = useId();
    const hintId = useId();
    const listRef = useRef<HTMLOListElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState('');
    const [message, setMessage] = useState('');

    const titleOf = ({ title }: PickableSet) =>
        title.trim() || t('explore:tile.untitled');
    const picked = value.flatMap(
        (id) => sets.find((set) => set.studysetUUID === id) ?? []
    );
    const isFull = picked.length >= PROFILE_PINNED_MAX;
    const save = (next: PickableSet[]) =>
        onChange(next.map((set) => set.studysetUUID));

    const move = (index: number, by: 1 | -1) => {
        const target = index + by;
        const set = picked[index];
        const other = picked[target];
        if (!set || !other) return;
        const next = [...picked];
        next[index] = other;
        next[target] = set;
        save(next);
        setMessage(
            t('settings.moved', {
                title: titleOf(set),
                position: target + 1,
                total: picked.length,
            })
        );
    };

    const remove = (index: number) => {
        const set = picked[index];
        if (!set) return;
        // The button goes with its set, so focus needs a new place first.
        const rows = listRef.current?.children;
        const next = rows?.[index + 1] ?? rows?.[index - 1];
        const button = next?.querySelector<HTMLElement>('[data-remove]');
        (button ?? inputRef.current)?.focus();
        save(picked.filter((_, i) => i !== index));
        setMessage(t('settings.removed', { title: titleOf(set) }));
    };

    return (
        <Box
            role="group"
            aria-labelledby={headingId}
            aria-describedby={hintId}
            sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
        >
            <Box
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    columnGap: 1.5,
                }}
            >
                <Typography
                    component="h3"
                    id={headingId}
                    sx={{ fontWeight: 600 }}
                >
                    {t('trophyCase')}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                    {t('settings.trophyCount', {
                        used: picked.length,
                        max: PROFILE_PINNED_MAX,
                    })}
                </Typography>
            </Box>
            <Typography id={hintId}>
                {sets.length === 0
                    ? t('settings.trophyNoSets')
                    : t('settings.trophyHint', { max: PROFILE_PINNED_MAX })}
            </Typography>
            {picked.length > 0 && (
                <Box
                    component="ol"
                    role="list"
                    ref={listRef}
                    sx={{
                        listStyle: 'none',
                        m: 0,
                        p: 0,
                        border: 1,
                        borderColor: 'text.secondary',
                        borderRadius: '0.625rem',
                    }}
                >
                    {picked.map((set, index) => {
                        const title = titleOf(set);
                        const isFirst = index === 0;
                        const isLast = index === picked.length - 1;
                        return (
                            <Box
                                component="li"
                                key={set.studysetUUID}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    p: '0.25rem 0.25rem 0.25rem 0.875rem',
                                    '&:not(:first-of-type)': {
                                        borderTop: 1,
                                        borderColor: 'divider',
                                    },
                                    // aria-disabled, not disabled: focus stays
                                    // on the button that was just pressed.
                                    '& .MuiIconButton-root': {
                                        width: '2.75rem',
                                        height: '2.75rem',
                                        color: 'text.primary',
                                        '&[aria-disabled="true"]': {
                                            opacity: 0.45,
                                            cursor: 'default',
                                        },
                                    },
                                }}
                            >
                                <Typography
                                    component="span"
                                    sx={{
                                        flex: 1,
                                        minWidth: 0,
                                        py: 1,
                                        fontWeight: 600,
                                        overflowWrap: 'anywhere',
                                    }}
                                >
                                    {title}
                                </Typography>
                                <IconButton
                                    aria-label={t('settings.moveUp', {
                                        title,
                                    })}
                                    aria-disabled={isFirst}
                                    onClick={() => move(index, -1)}
                                >
                                    <ArrowUpward />
                                </IconButton>
                                <IconButton
                                    aria-label={t('settings.moveDown', {
                                        title,
                                    })}
                                    aria-disabled={isLast}
                                    onClick={() => move(index, 1)}
                                >
                                    <ArrowDownward />
                                </IconButton>
                                <IconButton
                                    data-remove
                                    aria-label={t('settings.remove', {
                                        title,
                                    })}
                                    onClick={() => remove(index)}
                                >
                                    <Close />
                                </IconButton>
                            </Box>
                        );
                    })}
                </Box>
            )}
            {sets.length > 0 && (
                <Autocomplete<PickableSet>
                    // Picking a set adds it above and empties the field.
                    value={null}
                    inputValue={query}
                    onInputChange={(_e, text, reason) =>
                        setQuery(reason === 'reset' ? '' : text)
                    }
                    onChange={(_e, set) => {
                        if (!set || isFull) return;
                        save([...picked, set]);
                        setMessage(
                            t('settings.added', { title: titleOf(set) })
                        );
                    }}
                    options={
                        isFull
                            ? []
                            : sets.filter(
                                  (set) => !value.includes(set.studysetUUID)
                              )
                    }
                    noOptionsText={t(
                        isFull
                            ? 'settings.trophyFull'
                            : 'settings.trophyNoMatch'
                    )}
                    getOptionLabel={titleOf}
                    isOptionEqualToValue={(a, b) =>
                        a.studysetUUID === b.studysetUUID
                    }
                    renderOption={(props, set) => (
                        // Two sets can share a title.
                        <li {...props} key={set.studysetUUID}>
                            {titleOf(set)}
                        </li>
                    )}
                    renderInput={(params) => (
                        <TextField
                            {...params}
                            hiddenLabel
                            inputRef={inputRef}
                            placeholder={t('settings.trophyAdd')}
                            helperText={
                                isFull ? t('settings.trophyFull') : undefined
                            }
                            inputProps={{
                                ...params.inputProps,
                                'aria-label': t('settings.trophyAddLabel'),
                            }}
                            InputProps={{
                                ...params.InputProps,
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <Add />
                                    </InputAdornment>
                                ),
                            }}
                        />
                    )}
                />
            )}
            <VisuallyHidden role="status">{message}</VisuallyHidden>
        </Box>
    );
};

export default TrophyCasePicker;
