import { useEffect, useRef, useState } from 'react';
import {
    Box,
    Button,
    Container,
    Link,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import { SUBJECT_IDS, type TextbookList } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { QUERY_PARAMS } from 'shared/constants';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { looseKey } from 'shared/utilities/duplicateCards';
import { isHttpStatus } from 'state/api/apiClient';
import { useTextbooks } from 'state/api/textbooksAPI';
import {
    parseQueryParam,
    SEARCH_DEBOUNCE_MS,
    withQuery,
} from 'views/Explore/searchQuery';
import SubjectChips from 'views/Explore/SubjectChips';
import { parseSubjectParam, withSubject } from 'views/Explore/subjectFilter';
import NotFound from 'views/NotFound/NotFound';
import TextbooksUnavailable from './TextbooksUnavailable';

// Shorter searches match too many titles to say which book is missing.
const MIN_MISSING_CHARS = 3;

const matcher = (search: string) => {
    const words = looseKey(search).split(' ').filter(Boolean);
    return (title: string) => {
        const key = looseKey(title);
        return words.every((word) => key.includes(word));
    };
};

const MissingBook = ({ titles }: { titles: string[] }) => {
    const { t, i18n } = useTranslation();
    return (
        <Box sx={{ mt: 3 }}>
            <Typography>
                {titles.length > 0
                    ? t('textbooks.missingNamed', {
                          titles: new Intl.ListFormat(i18n.language).format(
                              titles
                          ),
                      })
                    : t('textbooks.missing')}
            </Typography>
            <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 1 }}>
                <Button component={RouterLink} to="/import">
                    {t('create.importCards')}
                </Button>
                <Button component={RouterLink} to="/create">
                    {t('textbooks.createSet')}
                </Button>
            </Stack>
        </Box>
    );
};

const BookList = ({ list }: { list: TextbookList }) => {
    const { t } = useTranslation();
    // In the URL, so Back from a book returns to the same results.
    const [params, setParams] = useSearchParams();
    const subject = parseSubjectParam(params.get(QUERY_PARAMS.EXPLORE_SUBJECT));
    const [search, setSearch] = useState(() =>
        parseQueryParam(params.get(QUERY_PARAMS.EXPLORE_QUERY))
    );
    // setSearchParams changes identity with the URL.
    const setParamsRef = useRef(setParams);
    setParamsRef.current = setParams;
    const isFirstRun = useRef(true);
    useEffect(() => {
        if (isFirstRun.current) {
            isFirstRun.current = false;
            return;
        }
        const id = setTimeout(
            () =>
                setParamsRef.current((prev) => withQuery(prev, search), {
                    replace: true,
                }),
            SEARCH_DEBOUNCE_MS
        );
        return () => clearTimeout(id);
    }, [search]);

    const matches = matcher(search);
    const books = list.books.filter(
        (book) => (!subject || book.subject === subject) && matches(book.title)
    );
    const missing =
        search.trim().length >= MIN_MISSING_CHARS
            ? list.unavailable.filter(matches)
            : [];
    const withBooks = new Set(list.books.map((book) => book.subject));

    return (
        <>
            <TextField
                type="search"
                label={t('textbooks.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                size="small"
                fullWidth
                sx={{ mb: 2, maxWidth: { sm: '24rem' } }}
            />
            <SubjectChips
                value={subject}
                onChange={(next) =>
                    setParams((prev) => withSubject(prev, next), {
                        replace: true,
                    })
                }
                subjects={SUBJECT_IDS.filter((id) => withBooks.has(id))}
            />
            <Typography role="status" variant="body2" color="text.secondary">
                {t('textbooks.bookCount', { count: books.length })}
            </Typography>
            {books.length > 0 && (
                <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
                    {books.map((book) => (
                        <Box
                            component="li"
                            key={book.slug}
                            sx={{
                                py: 1.5,
                                borderBottom: 1,
                                borderColor: 'divider',
                            }}
                        >
                            <Link
                                component={RouterLink}
                                to={`/textbooks/${book.slug}`}
                                lang="en"
                                sx={{ fontWeight: 600 }}
                            >
                                {book.title}
                            </Link>
                            <Typography variant="body2" color="text.secondary">
                                {[
                                    t('textbooks.chapterCount', {
                                        count: book.chapters,
                                    }),
                                    t('create.cardCount', {
                                        count: book.cards,
                                    }),
                                ].join(' · ')}
                            </Typography>
                        </Box>
                    ))}
                </Box>
            )}
            {(books.length === 0 || missing.length > 0) && (
                <MissingBook titles={missing} />
            )}
        </>
    );
};

const Textbooks = () => {
    const { t } = useTranslation();
    useBrowserTitle(t('textbooks.title'));
    const query = useTextbooks();
    if (isHttpStatus(query.error, 404)) return <NotFound />;

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Typography variant="h4" component="h1">
                {t('textbooks.title')}
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
                {t('textbooks.intro')}
            </Typography>
            {query.data ? (
                <BookList list={query.data} />
            ) : (
                <TextbooksUnavailable query={query} />
            )}
        </Container>
    );
};

export default Textbooks;
