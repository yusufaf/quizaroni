import { useId, useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    FormControlLabel,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ImportPreview } from 'components/ImportFlow/ImportFlow';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import { cardMediaBytes } from 'shared/utilities/ankiMedia';
import { strictKey } from 'shared/utilities/duplicateCards';
import {
    IMPORT_TITLE_MAX,
    planDeckSets,
    planSets,
    type PlannedSet,
    withMedia,
    withProgress,
} from 'shared/utilities/importSets';
import { isDue } from 'shared/utilities/srs';
import type { Card } from 'shared/types';
import { useGetAllStudysets } from 'state/api/studysetsAPI';

type Props = {
    preview: Omit<ImportPreview, 'format'>;
    /** What happens to a title the library already has, until it's changed. */
    takenDefault?: 'copy' | 'skip';
    /** Whether the library has this set under another title. */
    isOwned?: (set: PlannedSet) => boolean;
    onCreate: (sets: PlannedSet[]) => void;
};

type PlannedRow = {
    set: PlannedSet;
    // The library already has it, by this title or another.
    taken: false | 'title' | 'otherTitle';
    skipped: boolean;
    // What it will be called: its title, or a free copy name.
    name: string;
};

// Two restored sets can share a title, and each has its own choice.
const choiceKey = ({ source, title }: PlannedSet) => `${source ?? ''}:${title}`;

/** The last step before creating: names the new sets and says what they'll be. */
const NewSetsPanel = ({
    preview,
    takenDefault = 'copy',
    isOwned,
    onCreate,
}: Props) => {
    const {
        cards,
        suggestedTitle,
        onBack,
        decks,
        credits,
        languages,
        media,
        progress,
    } = preview;
    const hasLanguages = !!languages && Object.keys(languages).length > 0;
    const { t } = useTranslation();
    const listHeadingId = useId();
    const library = useGetAllStudysets();
    const [title, setTitle] = useState(
        () => suggestedTitle ?? t('import.defaultTitle')
    );
    // By planned title, since renaming the set or unticking cards can change
    // which parts there are.
    const [choices, setChoices] = useState<
        ReadonlyMap<string, 'copy' | 'skip'>
    >(new Map());
    const [keepSchedule, setKeepSchedule] = useState(false);
    const [isOffline, setIsOffline] = useState(false);

    // Files are stored with their card, so they count towards the size of its
    // set. Measured once: the plan is made again on every key in the title.
    const extraBytes = useMemo(() => {
        const sizes = new Map(
            [...(media?.files ?? [])].map(([cardUUID, files]) => [
                cardUUID,
                cardMediaBytes(files),
            ])
        );
        return (card: Card) => sizes.get(card.cardUUID) ?? 0;
    }, [media]);

    const trimmedTitle = title.trim();
    const { sets, tooLarge } = useMemo(
        () =>
            decks
                ? planDeckSets(
                      decks,
                      (deckTitle, part, total) =>
                          t('import.partTitle', {
                              title: deckTitle,
                              part,
                              total,
                          }),
                      extraBytes
                  )
                : planSets(
                      trimmedTitle,
                      cards,
                      (part, total) =>
                          t('import.partTitle', {
                              title: trimmedTitle,
                              part,
                              total,
                          }),
                      credits || hasLanguages
                          ? {
                                details: {
                                    labels: [],
                                    ...(credits && { credits }),
                                    ...(hasLanguages && {
                                        metadata: languages,
                                    }),
                                },
                            }
                          : undefined,
                      extraBytes
                  ),
        [
            decks,
            trimmedTitle,
            cards,
            credits,
            languages,
            hasLanguages,
            extraBytes,
            t,
        ]
    );

    const studysets = library.data?.studysets;
    const rows = useMemo(() => {
        const taken = new Set(studysets?.map((set) => strictKey(set.title)));
        const used = new Set([
            ...taken,
            ...sets.map((set) => strictKey(set.title)),
        ]);
        const copyName = (original: string): string => {
            let name = t('import.copyTitle', { title: original });
            for (let number = 2; used.has(strictKey(name)); number++) {
                name = t('import.copyTitleNumbered', {
                    title: original,
                    number,
                });
            }
            return name;
        };
        return sets.map((set): PlannedRow => {
            const titleTaken = taken.has(strictKey(set.title));
            if (!titleTaken && !isOwned?.(set)) {
                return {
                    set,
                    taken: false,
                    skipped: false,
                    name: set.title,
                };
            }
            const name = titleTaken ? copyName(set.title) : set.title;
            used.add(strictKey(name));
            return {
                set,
                taken: titleTaken ? 'title' : 'otherTitle',
                skipped:
                    (choices.get(choiceKey(set)) ?? takenDefault) === 'skip',
                name,
            };
        });
    }, [sets, choices, takenDefault, isOwned, studysets, t]);

    const toCreate = rows.filter((row) => !row.skipped);
    // The tick stays when the package is read again with other options.
    const schedule = keepSchedule && progress?.size ? progress : undefined;
    const countDueToday = (due: NonNullable<typeof progress>) => {
        const endOfToday = new Date();
        endOfToday.setHours(23, 59, 59, 999);
        return toCreate
            .flatMap(({ set }) => set.cards)
            .filter(({ cardUUID }) => {
                const row = due.get(cardUUID);
                return row !== undefined && isDue(row, endOfToday);
            }).length;
    };
    const anyTaken = rows.some((row) => row.taken);
    // A refetch counts too: after Import more, the cached list doesn't have
    // the sets made a moment ago yet.
    const isChecking = library.isFetching;
    const isUnchecked = !isChecking && (library.isError || library.isPaused);

    const handleChoice = (set: PlannedSet, choice: 'copy' | 'skip') =>
        setChoices((prev) => new Map(prev).set(choiceKey(set), choice));

    const handleCreate = () => {
        // Still focusable while checking, so it can still be pressed.
        if (isChecking) return;
        // Offline, the first create would wait without saying why.
        setIsOffline(!navigator.onLine);
        if (!navigator.onLine) return;
        onCreate(
            toCreate.map(({ set, name }) => {
                const named = { ...set, title: name };
                const planned = media ? withMedia(named, media) : named;
                return schedule ? withProgress(planned, schedule) : planned;
            })
        );
    };

    let createLabel = t('import.createSets', { count: toCreate.length });
    if (toCreate.length === 0) createLabel = t('import.nothingToCreate');
    else if (isChecking) createLabel = t('import.checkingLibrary');

    return (
        <Stack spacing={2} sx={{ mt: 3 }}>
            {/* Each deck is named after itself. */}
            {!decks && (
                <TextField
                    label={t('import.setTitle')}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    error={!trimmedTitle}
                    helperText={trimmedTitle ? ' ' : t('import.titleRequired')}
                    inputProps={{ maxLength: IMPORT_TITLE_MAX }}
                    fullWidth
                />
            )}

            {!decks && sets.length > 1 && (
                <Alert severity="info" role="none">
                    {t('import.splitNotice', { count: sets.length })}
                </Alert>
            )}
            {tooLarge.length > 0 && (
                <Alert severity="warning" role="none">
                    {t('import.cardTooLarge', { count: tooLarge.length })}
                </Alert>
            )}

            {((decks && rows.length > 0) || rows.length > 1 || anyTaken) && (
                <Box component="section" aria-labelledby={listHeadingId}>
                    <Typography
                        id={listHeadingId}
                        component="h3"
                        variant="subtitle1"
                    >
                        {t('import.newSets')}
                    </Typography>
                    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
                        {rows.map(({ set, taken, skipped, name }, index) => (
                            <Box
                                component="li"
                                // Two decks can share a title.
                                key={`${index}-${set.title}`}
                                sx={{
                                    py: 1.5,
                                    borderBottom: 1,
                                    borderColor: 'divider',
                                }}
                            >
                                <Typography sx={{ overflowWrap: 'anywhere' }}>
                                    {set.title}
                                </Typography>
                                <Typography
                                    variant="body2"
                                    color="text.secondary"
                                >
                                    {t('create.cardCount', {
                                        count: set.cards.length,
                                    })}
                                </Typography>
                                {taken && (
                                    <Stack
                                        spacing={1}
                                        sx={{ mt: 1 }}
                                        alignItems="flex-start"
                                    >
                                        <Typography variant="body2">
                                            {taken === 'title'
                                                ? t('import.existsNotice')
                                                : t('textbooks.inLibrary')}
                                        </Typography>
                                        <ToggleButtonGroup
                                            exclusive
                                            size="small"
                                            color="primary"
                                            value={skipped ? 'skip' : 'copy'}
                                            onChange={(
                                                _e,
                                                next: 'skip' | 'copy' | null
                                            ) => {
                                                if (next)
                                                    handleChoice(set, next);
                                            }}
                                            aria-label={t(
                                                'import.existsChoice',
                                                { title: set.title }
                                            )}
                                        >
                                            <ToggleButton value="skip">
                                                {t('import.skip')}
                                            </ToggleButton>
                                            <ToggleButton value="copy">
                                                {t('import.importAsCopy')}
                                            </ToggleButton>
                                        </ToggleButtonGroup>
                                        {!skipped && (
                                            <Typography
                                                variant="body2"
                                                color="text.secondary"
                                                sx={{
                                                    overflowWrap: 'anywhere',
                                                }}
                                            >
                                                {t('import.copyNamed', {
                                                    title: name,
                                                })}
                                            </Typography>
                                        )}
                                    </Stack>
                                )}
                            </Box>
                        ))}
                    </Box>
                </Box>
            )}

            {!!progress?.size && (
                <Box>
                    <FormControlLabel
                        control={
                            <Checkbox
                                size="small"
                                checked={keepSchedule}
                                onChange={(e) =>
                                    setKeepSchedule(e.target.checked)
                                }
                            />
                        }
                        label={t('import.keepSchedule')}
                    />
                    <Typography
                        variant="body2"
                        color="text.secondary"
                        role="status"
                    >
                        {schedule &&
                            t('import.dueToday', {
                                count: countDueToday(schedule),
                            })}
                    </Typography>
                </Box>
            )}

            {/* Always mounted, so screen readers notice the text change. */}
            <Box role="status">
                {anyTaken && (
                    <VisuallyHidden>{t('import.existsNotice')}</VisuallyHidden>
                )}
                {isUnchecked && (
                    <Alert severity="warning" role="none">
                        {t('import.libraryUnchecked')}
                    </Alert>
                )}
                {isOffline && (
                    <Alert severity="error" role="none">
                        {t('import.offline')}
                    </Alert>
                )}
            </Box>

            <Stack direction="row" spacing={1} justifyContent="flex-end">
                <Button onClick={onBack}>{t('create.previewBack')}</Button>
                <Button
                    variant="contained"
                    onClick={handleCreate}
                    disabled={
                        (!decks && !trimmedTitle) || toCreate.length === 0
                    }
                    aria-disabled={isChecking || undefined}
                >
                    {createLabel}
                </Button>
            </Stack>
        </Stack>
    );
};

export default NewSetsPanel;
