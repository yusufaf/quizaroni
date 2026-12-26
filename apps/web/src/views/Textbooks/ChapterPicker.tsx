import { useId, useMemo, useState } from 'react';
import {
    Box,
    Button,
    Checkbox,
    FormControlLabel,
    GlobalStyles,
    Paper,
    Typography,
} from '@mui/material';
import type { Textbook, TextbookChapter } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { strictKey } from 'shared/utilities/duplicateCards';
import { useGetAllStudysets } from 'state/api/studysetsAPI';
import { chapterSetTitle } from './textbookSets';

// The bar's height with a wrapped line, and a little space.
const BAR_SPACE = '7rem';

type RowProps = {
    chapter: TextbookChapter;
    checked: boolean;
    inLibrary: boolean;
    onToggle: () => void;
};

const ChapterRow = ({ chapter, checked, inLibrary, onToggle }: RowProps) => {
    const { t } = useTranslation();
    const previewId = useId();
    const [open, setOpen] = useState(false);
    const { number, title, cards } = chapter;

    return (
        <Box
            component="li"
            sx={{ borderBottom: 1, borderColor: 'divider', py: 0.5 }}
        >
            <Box
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    columnGap: 1,
                }}
            >
                <FormControlLabel
                    control={<Checkbox checked={checked} onChange={onToggle} />}
                    label={
                        <>
                            <span lang="en">{`${number}. ${title}`}</span>{' '}
                            <Typography
                                component="span"
                                variant="body2"
                                color="text.secondary"
                                sx={{ display: 'block' }}
                            >
                                {t('create.cardCount', {
                                    count: cards.length,
                                })}
                                {inLibrary && ` · ${t('textbooks.inLibrary')}`}
                            </Typography>
                        </>
                    }
                    sx={{
                        flex: '1 1 14rem',
                        minWidth: 0,
                        mr: 0,
                        overflowWrap: 'anywhere',
                    }}
                />
                <Button
                    size="small"
                    aria-label={t('textbooks.previewChapter', {
                        number,
                        title,
                    })}
                    aria-expanded={open}
                    aria-controls={open ? previewId : undefined}
                    onClick={() => setOpen(!open)}
                    sx={{ ml: 'auto' }}
                >
                    {t('textbooks.preview')}
                </Button>
            </Box>
            {open && (
                <Box
                    component="dl"
                    id={previewId}
                    lang="en"
                    sx={{ m: 0, pl: { xs: 1, sm: 4 }, pb: 1 }}
                >
                    {cards.map(({ term, definition }, index) => (
                        <Box key={index} sx={{ py: 0.75 }}>
                            <Typography
                                component="dt"
                                variant="body2"
                                fontWeight={600}
                            >
                                {term}
                            </Typography>
                            <Typography
                                component="dd"
                                variant="body2"
                                sx={{ m: 0 }}
                            >
                                {definition}
                            </Typography>
                        </Box>
                    ))}
                </Box>
            )}
        </Box>
    );
};

type Props = {
    book: Textbook;
    headingId: string;
    /** Chapter numbers, which outlast a refetch of the book. */
    selected: ReadonlySet<number>;
    onChange: (selected: ReadonlySet<number>) => void;
    onContinue: () => void;
};

const ChapterPicker = ({
    book,
    headingId,
    selected,
    onChange,
    onContinue,
}: Props) => {
    const { t } = useTranslation();
    const studysets = useGetAllStudysets().data?.studysets;
    const libraryTitles = useMemo(
        () => new Set(studysets?.map((set) => strictKey(set.title))),
        [studysets]
    );

    const { chapters } = book;
    const ticked = chapters.filter(({ number }) => selected.has(number));
    const cardTotal = ticked.reduce(
        (total, chapter) => total + chapter.cards.length,
        0
    );
    const skipped = chapters.reduce(
        (total, chapter) => total + chapter.skipped,
        0
    );
    const allSelected = ticked.length === chapters.length;
    const someSelected = ticked.length > 0 && !allSelected;

    const handleToggle = ({ number }: TextbookChapter) => {
        const next = new Set(selected);
        if (!next.delete(number)) next.add(number);
        onChange(next);
    };

    return (
        <>
            {/* Keeps a tabbed-to chapter clear of the bar below. */}
            <GlobalStyles
                styles={{
                    html: {
                        scrollPaddingBottom: `calc(var(--bottom-nav-offset) + ${BAR_SPACE})`,
                    },
                }}
            />
            {skipped > 0 && (
                <Typography variant="body2" color="text.secondary">
                    {t('textbooks.skipped', { count: skipped })}
                </Typography>
            )}
            <Box role="group" aria-labelledby={headingId}>
                <FormControlLabel
                    control={
                        <Checkbox
                            checked={allSelected}
                            indeterminate={someSelected}
                            // MUI only draws the mixed state.
                            inputRef={(input: HTMLInputElement | null) => {
                                if (input) input.indeterminate = someSelected;
                            }}
                            onChange={() =>
                                onChange(
                                    new Set(
                                        allSelected
                                            ? []
                                            : chapters.map(
                                                  ({ number }) => number
                                              )
                                    )
                                )
                            }
                        />
                    }
                    label={t('textbooks.selectAll')}
                />
                <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
                    {chapters.map((chapter) => (
                        <ChapterRow
                            key={chapter.number}
                            chapter={chapter}
                            checked={selected.has(chapter.number)}
                            inLibrary={libraryTitles.has(
                                strictKey(chapterSetTitle(book, chapter))
                            )}
                            onToggle={() => handleToggle(chapter)}
                        />
                    ))}
                </Box>
            </Box>
            <Paper
                elevation={4}
                sx={{
                    position: 'sticky',
                    bottom: 'var(--bottom-nav-offset)',
                    zIndex: 1,
                    mt: 2,
                    px: 2,
                    py: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                }}
            >
                <Typography role="status">
                    {ticked.length === 0
                        ? t('textbooks.noneSelected')
                        : `${t('textbooks.selectedCount', {
                              count: ticked.length,
                          })} · ${t('create.cardCount', { count: cardTotal })}`}
                </Typography>
                <Button
                    variant="contained"
                    disabled={ticked.length === 0}
                    onClick={onContinue}
                >
                    {t('textbooks.continue')}
                </Button>
            </Paper>
        </>
    );
};

export default ChapterPicker;
