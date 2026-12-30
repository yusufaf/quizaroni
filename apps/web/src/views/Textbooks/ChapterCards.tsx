import {
    Box,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import type { SetLanguages, TextbookChapter } from '@quizaroni/shared-types';
import ListenButton from 'components/CardMedia/ListenButton';
import CardText from 'components/CardText/CardText';
import { dateLocale } from 'i18n/languages';
import { cardTextProps, listenTo } from 'shared/utilities/cardLanguage';
import { languageName } from 'shared/utilities/languageNames';

type Props = {
    cards: TextbookChapter['cards'];
    /** Set for a language course. */
    languages?: Required<SetLanguages>;
    /** Names the table of a language course. */
    label: string;
    id?: string;
    sx?: SxProps<Theme>;
};

const WordTable = ({
    cards,
    languages,
    label,
}: Required<Pick<Props, 'cards' | 'languages' | 'label'>>) => (
    <Table size="small" aria-label={label} sx={{ tableLayout: 'fixed' }}>
        <TableHead>
            <TableRow>
                {[languages.termLanguage, languages.definitionLanguage].map(
                    (tag) => (
                        <TableCell
                            key={tag}
                            // Room for Listen beside the word.
                            sx={{
                                px: 0.5,
                                '&:first-of-type': { width: '58%' },
                            }}
                        >
                            {languageName(tag, dateLocale())}
                        </TableCell>
                    )
                )}
            </TableRow>
        </TableHead>
        <TableBody>
            {cards.map(({ term, definition }, index) => {
                const reading = listenTo(languages, 'term', term);
                return (
                    <TableRow key={index}>
                        <TableCell
                            component="th"
                            scope="row"
                            sx={{ px: 0.5, fontWeight: 600 }}
                        >
                            <Box
                                sx={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                    columnGap: 1,
                                }}
                            >
                                {reading && <ListenButton {...reading} />}
                                <Box
                                    sx={{ flex: '1 1 4rem', minWidth: 0 }}
                                    {...cardTextProps(languages, 'term')}
                                >
                                    <CardText text={term} />
                                </Box>
                            </Box>
                        </TableCell>
                        <TableCell
                            sx={{ px: 0.5 }}
                            {...cardTextProps(languages, 'definition')}
                        >
                            <CardText text={definition} />
                        </TableCell>
                    </TableRow>
                );
            })}
        </TableBody>
    </Table>
);

const ChapterCards = ({ cards, languages, label, id, sx }: Props) => {
    const styles = [
        { m: 0, overflowWrap: 'anywhere' },
        ...(Array.isArray(sx) ? sx : [sx]),
    ];
    if (languages) {
        return (
            <Box id={id} sx={styles}>
                <WordTable cards={cards} languages={languages} label={label} />
            </Box>
        );
    }
    return (
        <Box component="dl" id={id} lang="en" sx={styles}>
            {cards.map(({ term, definition }, index) => (
                <Box key={index} sx={{ py: 0.75 }}>
                    <Typography component="dt" variant="body2" fontWeight={600}>
                        <CardText text={term} />
                    </Typography>
                    <Typography component="dd" variant="body2" sx={{ m: 0 }}>
                        <CardText text={definition} />
                    </Typography>
                </Box>
            ))}
        </Box>
    );
};

export default ChapterCards;
