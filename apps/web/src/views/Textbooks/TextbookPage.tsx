import type { RefObject } from 'react';
import {
    Alert,
    Box,
    Button,
    Link,
    Skeleton,
    Stack,
    Typography,
} from '@mui/material';
import { Check } from '@mui/icons-material';
import {
    chapterName,
    isPhrasebook,
    type Textbook,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import SetCredit from 'shared/components/SetCredit/SetCredit';
import { STUDY_MODES } from 'shared/constants';
import { relativeDay } from 'shared/utilities/localDay';
import { studyPath } from 'shared/utilities/studyCardFilter';
import BookPage, { bookPath } from './BookPage';
import {
    type ChapterProgress,
    courseNext,
    isDone,
} from './courseProgress';
import { unitOf } from './textbookSets';
import { useCourse } from './useCourse';

const NextSteps = ({
    book,
    chapters,
}: {
    book: Textbook;
    chapters: ChapterProgress[];
}) => {
    const { t, i18n } = useTranslation();
    const { next, review, nextReview } = courseNext(chapters);
    if (nextReview) {
        return (
            <Typography>
                {t('textbooks.allStudied', {
                    when: relativeDay(nextReview, new Date(), i18n.language),
                })}
            </Typography>
        );
    }
    return (
        <>
            {next && (
                <Button
                    component={RouterLink}
                    to={`${bookPath(book.slug)}/${next.progress.chapter.number}`}
                    variant="contained"
                >
                    {t(
                        next.isStart
                            ? 'textbooks.startWith'
                            : 'textbooks.continueWith',
                        { title: chapterName(next.progress.chapter) }
                    )}
                </Button>
            )}
            {review?.set && (
                <Button
                    component={RouterLink}
                    to={studyPath(review.set.studysetUUID, STUDY_MODES.REVIEW)}
                    variant={next ? 'outlined' : 'contained'}
                    sx={{ flexDirection: 'column', lineHeight: 1.3 }}
                >
                    <span>
                        {t('textbooks.reviewDue', { count: review.due })}
                    </span>{' '}
                    <Typography component="span" variant="caption" lang="en">
                        {chapterName(review.chapter)}
                    </Typography>
                </Button>
            )}
        </>
    );
};

const ChapterRow = ({
    book,
    progress,
    isReady,
}: {
    book: Textbook;
    progress: ChapterProgress;
    /** Whether the progress is known, not only the chapter. */
    isReady: boolean;
}) => {
    const { t } = useTranslation();
    const { chapter, studied, total, due } = progress;
    const getStatus = () => {
        if (!isReady || total === 0) {
            return t('create.cardCount', { count: total });
        }
        if (studied === 0) return t('textbooks.notStarted');
        return [
            t('textbooks.studied', { studied, count: total }),
            ...(due > 0 ? [t('textbooks.due', { count: due })] : []),
        ].join(' · ');
    };

    return (
        <Box component="li" sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <Link
                component={RouterLink}
                to={`${bookPath(book.slug)}/${chapter.number}`}
                underline="none"
                color="inherit"
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    px: 1,
                    py: 1.25,
                    overflowWrap: 'anywhere',
                    '&:hover': { bgcolor: 'action.hover' },
                    '&:focus-visible': { outlineOffset: '-2px' },
                }}
            >
                <Box sx={{ minWidth: 0 }}>
                    <span lang="en">{chapterName(chapter)}</span>{' '}
                    <Typography
                        component="span"
                        variant="body2"
                        color="text.secondary"
                        sx={{ display: 'block' }}
                    >
                        {getStatus()}
                    </Typography>
                </Box>
                {isReady && isDone(progress) && (
                    <Check color="success" aria-hidden sx={{ ml: 'auto' }} />
                )}
            </Link>
        </Box>
    );
};

const CourseBody = ({
    book,
    headingRef,
}: {
    book: Textbook;
    headingRef: RefObject<HTMLHeadingElement>;
}) => {
    const { t } = useTranslation();
    const course = useCourse(book);
    const isReady = course.status === 'ready';
    const isGuest = course.status === 'guest';
    const sum = (key: 'cards' | 'skipped') =>
        book.chapters.reduce(
            (total, chapter) =>
                total +
                (key === 'cards' ? chapter.cards.length : chapter.skipped),
            0
        );
    const skipped = sum('skipped');
    // Before the progress is known, the rows are about the book alone.
    const rows: ChapterProgress[] =
        isReady && course.chapters
            ? course.chapters
            : book.chapters.map((chapter) => ({
                  chapter,
                  total: chapter.cards.length,
                  studied: 0,
                  due: 0,
                  lastStudied: null,
                  nextReview: null,
              }));

    return (
        <>
            <Typography sx={{ mb: 1 }}>
                {[
                    t('textbooks.chapterCount', {
                        ...unitOf(book),
                        count: book.chapters.length,
                    }),
                    t('create.cardCount', { count: sum('cards') }),
                ].join(' · ')}
            </Typography>
            <SetCredit credits={[book.credit]} />
            {book.languages && (
                <Typography variant="body2" color="text.secondary">
                    {t(
                        isPhrasebook(book.credit)
                            ? 'textbooks.byVolunteers'
                            : 'textbooks.ownWords'
                    )}
                </Typography>
            )}
            {skipped > 0 && (
                <Typography variant="body2" color="text.secondary">
                    {t('textbooks.skipped', {
                        ...unitOf(book),
                        count: skipped,
                    })}
                </Typography>
            )}
            <Stack
                direction="row"
                useFlexGap
                flexWrap="wrap"
                alignItems="stretch"
                gap={1}
                sx={{ my: 3, minHeight: '2.5rem' }}
            >
                {(isReady || isGuest) && (
                    <NextSteps book={book} chapters={rows} />
                )}
                {course.status === 'loading' && (
                    <Skeleton variant="rounded" width="16rem" height="2.5rem" />
                )}
                {course.status === 'failed' && (
                    <Alert
                        severity="error"
                        sx={{ width: '100%' }}
                        action={
                            <Button
                                color="inherit"
                                size="small"
                                onClick={() => {
                                    headingRef.current?.focus();
                                    course.retry();
                                }}
                            >
                                {t('import.retry')}
                            </Button>
                        }
                    >
                        {t('textbooks.progressFailed')}
                    </Alert>
                )}
                {/* Above the chapters, since a book can have dozens. */}
                {!isGuest && (
                    <Button
                        component={RouterLink}
                        to={`${bookPath(book.slug)}/add`}
                    >
                        {t('textbooks.addSeveral', unitOf(book))}
                    </Button>
                )}
            </Stack>
            <Box
                component="ul"
                sx={{
                    listStyle: 'none',
                    p: 0,
                    m: 0,
                    borderTop: 1,
                    borderColor: 'divider',
                }}
            >
                {rows.map((progress) => (
                    <ChapterRow
                        key={progress.chapter.number}
                        book={book}
                        progress={progress}
                        isReady={isReady}
                    />
                ))}
            </Box>
        </>
    );
};

/** A book's chapters in order, and how far the student has got. */
const TextbookPage = () => {
    const { t } = useTranslation();
    return (
        <BookPage
            title={(book) => book.title}
            // Search engines that run scripts read it.
            tabTitle={({ title }) => t('textbooks.bookTabTitle', { title })}
            titleLang="en"
        >
            {(book, headingRef) => (
                <CourseBody
                    key={book.slug}
                    book={book}
                    headingRef={headingRef}
                />
            )}
        </BookPage>
    );
};

export default TextbookPage;
