import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Container, Link, Typography } from '@mui/material';
import type { Textbook } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import SetCredit from 'shared/components/SetCredit/SetCredit';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import type { PlannedSet } from 'shared/utilities/importSets';
import { isHttpStatus } from 'state/api/apiClient';
import { useTextbook } from 'state/api/textbooksAPI';
import ImportRun from 'views/Import/ImportRun';
import NewSetsPanel from 'views/Import/NewSetsPanel';
import NotFound from 'views/NotFound/NotFound';
import ChapterPicker from './ChapterPicker';
import { chapterDecks } from './textbookSets';
import TextbooksUnavailable from './TextbooksUnavailable';

type StepsProps = {
    book: Textbook;
    /** Whether this replaces a finished run, whose button had focus. */
    isRestart: boolean;
    onCreate: (sets: PlannedSet[]) => void;
};

/** Choosing chapters, then checking the sets they'll make. */
const ChapterSteps = ({ book, isRestart, onCreate }: StepsProps) => {
    const { t } = useTranslation();
    const headingId = useId();
    const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
    const [isChecking, setIsChecking] = useState(false);
    const decks = useMemo(
        () =>
            isChecking
                ? chapterDecks(
                      book,
                      book.chapters.filter(({ number }) => selected.has(number))
                  )
                : [],
        [isChecking, book, selected]
    );

    // Changing step unmounts the button that was pressed.
    const headingRef = useRef<HTMLHeadingElement>(null);
    const prevStepRef = useRef(isRestart ? null : isChecking);
    useEffect(() => {
        if (prevStepRef.current === isChecking) return;
        prevStepRef.current = isChecking;
        headingRef.current?.focus();
    }, [isChecking]);

    return (
        <>
            <Typography
                id={headingId}
                component="h2"
                variant="h6"
                ref={headingRef}
                tabIndex={-1}
                sx={{ '&:focus': { outline: 'none' } }}
            >
                {isChecking
                    ? t('textbooks.checkSets')
                    : t('textbooks.chooseChapters')}
            </Typography>
            {isChecking ? (
                <NewSetsPanel
                    preview={{
                        cards: [],
                        decks,
                        suggestedTitle: null,
                        onBack: () => setIsChecking(false),
                    }}
                    takenDefault="skip"
                    onCreate={onCreate}
                />
            ) : (
                <ChapterPicker
                    book={book}
                    headingId={headingId}
                    selected={selected}
                    onChange={setSelected}
                    onContinue={() => setIsChecking(true)}
                />
            )}
        </>
    );
};

const TextbookPage = () => {
    const { t } = useTranslation();
    const { slug = '' } = useParams();
    const query = useTextbook(slug);
    const book = query.data;
    const headingRef = useRef<HTMLHeadingElement>(null);
    useBrowserTitle(book?.title ?? t('textbooks.title'));
    if (isHttpStatus(query.error, 404)) return <NotFound />;

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Link component={RouterLink} to="/textbooks">
                {t('textbooks.allBooks')}
            </Link>
            <Typography
                variant="h4"
                component="h1"
                lang={book && 'en'}
                ref={headingRef}
                tabIndex={-1}
                sx={{
                    mt: 1,
                    mb: book ? 1 : 2,
                    overflowWrap: 'anywhere',
                    '&:focus': { outline: 'none' },
                }}
            >
                {book?.title ?? t('textbooks.title')}
            </Typography>
            {book ? (
                <>
                    <SetCredit credits={[book.credit]} sx={{ mb: 3 }} />
                    <ImportRun
                        key={slug}
                        origin={`/textbooks/${slug}`}
                        source="textbook"
                        moreLabel={t('textbooks.moreChapters')}
                    >
                        {(start, isRestart) => (
                            <ChapterSteps
                                book={book}
                                isRestart={isRestart}
                                onCreate={(sets) => start(sets, 'textbook')}
                            />
                        )}
                    </ImportRun>
                </>
            ) : (
                <TextbooksUnavailable query={query} headingRef={headingRef} />
            )}
        </Container>
    );
};

export default TextbookPage;
