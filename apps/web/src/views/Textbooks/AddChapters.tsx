import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react';
import { Typography } from '@mui/material';
import type { Textbook } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import type { PlannedSet } from 'shared/utilities/importSets';
import { useGetAllStudysets } from 'state/api/studysetsAPI';
import ImportRun from 'views/Import/ImportRun';
import NewSetsPanel from 'views/Import/NewSetsPanel';
import BookPage, { bookPath } from './BookPage';
import ChapterPicker from './ChapterPicker';
import { ownedChapters } from './courseProgress';
import { chapterDecks, unitOf } from './textbookSets';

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

    const studysets = useGetAllStudysets().data?.studysets;
    const owned = useMemo(
        () => ownedChapters(studysets, book),
        [studysets, book]
    );
    const isOwned = useCallback(
        ({ details }: PlannedSet) =>
            owned.has(details?.metadata?.textbook?.chapter ?? NaN),
        [owned]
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
                    : t('textbooks.chooseChapters', unitOf(book))}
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
                    isOwned={isOwned}
                    onCreate={onCreate}
                />
            ) : (
                <ChapterPicker
                    book={book}
                    headingId={headingId}
                    selected={selected}
                    owned={owned}
                    onChange={setSelected}
                    onContinue={() => setIsChecking(true)}
                />
            )}
        </>
    );
};

/** Makes sets from several chapters at once. */
const AddChapters = () => {
    const { t } = useTranslation();
    return (
        <BookPage
            backToBook
            title={(book) => t('textbooks.addSeveral', unitOf(book))}
        >
            {(book) => (
                <ImportRun
                    key={book.slug}
                    origin={`${bookPath(book.slug)}/add`}
                    source="textbook"
                    moreLabel={t('textbooks.moreChapters', unitOf(book))}
                >
                    {(start, isRestart) => (
                        <ChapterSteps
                            book={book}
                            isRestart={isRestart}
                            onCreate={(sets) => start(sets, 'textbook')}
                        />
                    )}
                </ImportRun>
            )}
        </BookPage>
    );
};

export default AddChapters;
