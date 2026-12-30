import { useState } from 'react';
import {
    Alert,
    Button,
    CircularProgress,
    Link,
    Stack,
    Typography,
} from '@mui/material';
import type { Textbook, TextbookChapter } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import SetCredit from 'shared/components/SetCredit/SetCredit';
import {
    finishAfterSignIn,
    useFinishAfterSignIn,
} from 'shared/hooks/useFinishAfterSignIn';
import BookPage, { bookPath } from './BookPage';
import ChapterCards from './ChapterCards';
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
                    t('textbooks.chapterNumber', { number: chapter.number }),
                    t('create.cardCount', { count: chapter.cards.length }),
                ].join(' · ')}
            </Typography>
            <SetCredit credits={[book.credit]} />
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
                            title: `${next.number}. ${next.title}`,
                        })}
                    </Link>
                )}
            </Stack>
            {error && (
                <Alert severity="error" sx={{ mb: 2 }}>
                    {t(error)}
                </Alert>
            )}
            {isGuest && trying === 'open' ? (
                <TryCards
                    cards={tryCards}
                    total={chapter.cards.length}
                    from={path}
                    onSignIn={() => finishAfterSignIn(path)}
                    onClose={() => setTrying('closed')}
                />
            ) : (
                <>
                    {isGuest && (
                        <Typography sx={{ mb: 2 }}>
                            <Link
                                component={RouterLink}
                                to="/login"
                                state={{ from: path }}
                                onClick={() => finishAfterSignIn(path)}
                            >
                                {t('textbooks.loginToStudy', {
                                    count: chapter.cards.length,
                                })}
                            </Link>
                        </Typography>
                    )}
                    <ChapterCards cards={chapter.cards} />
                </>
            )}
        </>
    );
};

/** One chapter: its cards, and a button to study them. */
const ChapterPage = () => {
    const { chapter: param = '' } = useParams();
    const find = (book: Textbook) =>
        book.chapters.find(({ number }) => String(number) === param);
    return (
        <BookPage
            backToBook
            title={(book) => find(book)?.title ?? null}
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
