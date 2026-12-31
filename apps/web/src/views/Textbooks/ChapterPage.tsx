import { useState } from 'react';
import {
    Alert,
    Button,
    CircularProgress,
    Link,
    Stack,
    Typography,
} from '@mui/material';
import {
    chapterName,
    isPhrasebook,
    type Textbook,
    type TextbookChapter,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import SetCredit from 'shared/components/SetCredit/SetCredit';
import {
    finishState,
    useFinishAfterSignIn,
} from 'shared/hooks/useFinishAfterSignIn';
import { dateLocale } from 'i18n/languages';
import { languageName } from 'shared/utilities/languageNames';
import BookPage, { bookPath } from './BookPage';
import ChapterCards from './ChapterCards';
import { positionIn, unitOf } from './textbookSets';
import TryCards from './TryCards';
import { useCourse } from './useCourse';
import { useStudyChapter } from './useStudyChapter';

const TRY_CARDS = 10;

const ChapterBody = ({
    book,
    chapter,
}: {
    book: Textbook;
    chapter: TextbookChapter;
}) => {
    const { t } = useTranslation();
    const { status, chapters } = useCourse(book);
    const isGuest = status === 'guest';
    const path = `${bookPath(book.slug)}/${chapter.number}`;
    const index = book.chapters.indexOf(chapter);
    const next = book.chapters[index + 1];
    const { study, isStarting, error } = useStudyChapter(
        book,
        chapter,
        // Until then, a set studied on another device could be the one to open.
        status === 'loading' ? undefined : chapters?.[index]?.set?.studysetUUID
    );

    useFinishAfterSignIn(path, study);
    const [trying, setTrying] = useState<'open' | 'closed'>();
    const tryCards = chapter.cards.slice(0, TRY_CARDS);

    const handleCopy = async () => {
        const position = toast.POSITION.BOTTOM_LEFT;
        // Built here, so a query or hash in the address isn't shared.
        const url = `${window.location.origin}${path}`;
        try {
            // Missing on plain-HTTP origins, which throws here too.
            await navigator.clipboard.writeText(url);
            toast.success(t('dialogs.share.copied'), { position });
        } catch {
            toast.error(t('textbooks.copyFailed'), { position });
        }
    };

    return (
        <>
            <Typography sx={{ mb: 1 }}>
                {[
                    t('textbooks.chapterNumber', positionIn(book, chapter)),
                    t('create.cardCount', { count: chapter.cards.length }),
                ].join(' · ')}
            </Typography>
            <SetCredit credits={[book.credit]} />
            {isPhrasebook(book.credit) && (
                <Typography variant="body2" color="text.secondary">
                    {t('textbooks.byVolunteers')}
                </Typography>
            )}
            <Stack
                direction="row"
                useFlexGap
                flexWrap="wrap"
                alignItems="center"
                gap={1}
                sx={{ mt: 3, mb: 2 }}
            >
                {isGuest ? (
                    trying !== 'open' && (
                        <Button
                            variant="contained"
                            // Focus was on the button that closed the cards.
                            autoFocus={trying === 'closed'}
                            onClick={() => setTrying('open')}
                        >
                            {t('textbooks.tryCards', {
                                count: tryCards.length,
                            })}
                        </Button>
                    )
                ) : (
                    <Button
                        variant="contained"
                        onClick={study}
                        startIcon={
                            isStarting && (
                                <CircularProgress size="1rem" color="inherit" />
                            )
                        }
                    >
                        {t('textbooks.study')}
                    </Button>
                )}
                <Button variant="outlined" onClick={() => void handleCopy()}>
                    {t('textbooks.copyLink')}
                </Button>
                {next && (
                    <Link
                        component={RouterLink}
                        to={`${bookPath(book.slug)}/${next.number}`}
                        sx={{ ml: { sm: 'auto' }, overflowWrap: 'anywhere' }}
                    >
                        {t('textbooks.nextChapter', {
                            title: chapterName(next),
                        })}
                    </Link>
                )}
            </Stack>
            {error && (
                <Alert severity="error" sx={{ mb: 2 }}>
                    {t(error, unitOf(book))}
                </Alert>
            )}
            {isGuest && trying === 'open' ? (
                <TryCards
                    book={book}
                    cards={tryCards}
                    total={chapter.cards.length}
                    from={path}
                    onClose={() => setTrying('closed')}
                />
            ) : (
                <>
                    {isGuest && (
                        <Typography sx={{ mb: 2 }}>
                            <Link
                                component={RouterLink}
                                to="/login"
                                state={finishState(path)}
                            >
                                {t('textbooks.loginToStudy', {
                                    ...unitOf(book),
                                    count: chapter.cards.length,
                                })}
                            </Link>
                        </Typography>
                    )}
                    <ChapterCards
                        cards={chapter.cards}
                        languages={book.languages}
                        label={chapterName(chapter)}
                    />
                </>
            )}
        </>
    );
};

/** One chapter: its cards, and a button to study them. */
const ChapterPage = () => {
    const { t } = useTranslation();
    const { chapter: param = '' } = useParams();
    const find = (book: Textbook) =>
        book.chapters.find(({ number }) => String(number) === param);
    return (
        <BookPage
            backToBook
            title={(book) => {
                const chapter = find(book);
                if (!chapter) return null;
                return chapter.label ? chapterName(chapter) : chapter.title;
            }}
            // Search engines that run scripts read it.
            tabTitle={(book) => {
                const { languages } = book;
                const chapter = find(book);
                if (!languages || !chapter) return undefined;
                return t('textbooks.lessonTabTitle', {
                    title: chapter.title,
                    language: languageName(
                        languages.termLanguage,
                        dateLocale()
                    ),
                });
            }}
            titleLang="en"
        >
            {(book) => {
                const chapter = find(book);
                return (
                    chapter && (
                        <ChapterBody
                            key={`${book.slug} ${param}`}
                            book={book}
                            chapter={chapter}
                        />
                    )
                );
            }}
        </BookPage>
    );
};

export default ChapterPage;
