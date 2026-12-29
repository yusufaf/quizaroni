import {
    isSameTextbook,
    type Textbook,
    type TextbookChapter,
} from '@quizaroni/shared-types';
import type { Studyset } from 'shared/types';
import { strictKey } from 'shared/utilities/duplicateCards';
import type { StudyStats } from 'state/local/repositories';
import { chapterSetTitle } from './textbookSets';

// A renamed set or a saved copy has only its cards to go by. It must hold at
// least this much of the chapter, and little else, so that a set combined from
// several chapters counts as none of them.
const MIN_CHAPTER_SHARE = 0.5;
const MIN_SET_SHARE = 0.8;

type BookSet = Pick<
    Studyset,
    'studysetUUID' | 'title' | 'cards' | 'credits' | 'metadata'
>;

// The library is only loosely validated, so malformed cards are skipped.
const termKeys = (cards: readonly unknown[]): string[] =>
    cards.flatMap((card) => {
        const term = (card as { term?: unknown } | null)?.term;
        return typeof term === 'string' ? strictKey(term) : [];
    });

/** The number of the chapter this set is for, if it's for one. */
export const chapterOf = (set: BookSet, book: Textbook): number | undefined => {
    const made = set.metadata?.textbook;
    if (made) {
        return made.slug === book.slug &&
            book.chapters.some(({ number }) => number === made.chapter)
            ? made.chapter
            : undefined;
    }

    const title = strictKey(set.title);
    const titled = book.chapters.find(
        (chapter) => strictKey(chapterSetTitle(book, chapter)) === title
    );
    if (titled) return titled.number;

    if (!set.credits?.some((credit) => isSameTextbook(credit, book.credit))) {
        return undefined;
    }
    const setTerms = termKeys(set.cards);
    let best: { number: number; shared: number } | undefined;
    for (const { number, cards } of book.chapters) {
        const terms = new Set(termKeys(cards));
        const fromChapter = setTerms.filter((term) => terms.has(term));
        const shared = new Set(fromChapter).size;
        if (
            shared > 0 &&
            shared >= terms.size * MIN_CHAPTER_SHARE &&
            fromChapter.length >= setTerms.length * MIN_SET_SHARE &&
            shared > (best?.shared ?? 0)
        ) {
            best = { number, shared };
        }
    }
    return best?.number;
};

/** The numbers of the chapters these sets are for. */
export const ownedChapters = (
    sets: readonly BookSet[] | undefined,
    book: Textbook
): ReadonlySet<number> =>
    new Set(sets?.flatMap((set) => chapterOf(set, book) ?? []));

export type ChapterProgress = {
    chapter: TextbookChapter;
    /** The set Study opens: the one studied last, if there are several. */
    set?: BookSet;
    /** Cards in that set, or in the chapter when there's none. */
    total: number;
    studied: number;
    due: number;
    lastStudied: string | null;
    nextReview: string | null;
};

const NOT_STUDIED: StudyStats = {
    studied: 0,
    due: 0,
    lastStudied: null,
    nextReview: null,
};

export const chapterProgress = (
    book: Textbook,
    sets: readonly BookSet[],
    stats: ReadonlyMap<string, StudyStats>
): ChapterProgress[] => {
    const byChapter = new Map<number, BookSet>();
    const statsOf = (set: BookSet | undefined) =>
        (set && stats.get(set.studysetUUID)) ?? NOT_STUDIED;
    for (const set of sets) {
        const number = chapterOf(set, book);
        if (number === undefined) continue;
        const other = byChapter.get(number);
        if (
            !other ||
            (statsOf(set).lastStudied ?? '') >
                (statsOf(other).lastStudied ?? '')
        ) {
            byChapter.set(number, set);
        }
    }
    return book.chapters.map((chapter) => {
        const set = byChapter.get(chapter.number);
        return {
            chapter,
            set,
            total: set?.cards.length ?? chapter.cards.length,
            ...statsOf(set),
        };
    });
};

export const isDone = ({ studied, total }: ChapterProgress) =>
    total > 0 && studied >= total;

const midnight = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

/** "today", "tomorrow" or "in 5 days", by the calendar here. */
export const relativeDay = (iso: string, now: Date, locale: string): string =>
    new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
        Math.max(0, (midnight(new Date(iso)) - midnight(now)) / 86_400_000),
        'day'
    );

export type CourseNext = {
    /** The chapter to go on with, and whether anything was studied before. */
    next?: { progress: ChapterProgress; isStart: boolean };
    /** The other chapter with the most due cards. */
    review?: ChapterProgress;
    /** When the first card comes back, once nothing is left to do. */
    nextReview?: string;
};

/** What the course page offers first. */
export const courseNext = (chapters: ChapterProgress[]): CourseNext => {
    const hasNew = (chapter: ChapterProgress) =>
        chapter.studied < chapter.total;
    let last = -1;
    chapters.forEach(({ lastStudied }, i) => {
        if (lastStudied && lastStudied > (chapters[last]?.lastStudied ?? '')) {
            last = i;
        }
    });

    const current = chapters[last];
    const next =
        current && (hasNew(current) || current.due > 0)
            ? current
            : (chapters.slice(last + 1).find(hasNew) ?? chapters.find(hasNew));
    const review = chapters
        .filter((chapter) => chapter !== next && chapter.due > 0)
        .reduce<ChapterProgress | undefined>(
            (most, chapter) =>
                chapter.due > (most?.due ?? 0) ? chapter : most,
            undefined
        );
    const nextReview =
        next || review
            ? undefined
            : chapters.flatMap((chapter) => chapter.nextReview ?? []).sort()[0];
    return {
        ...(next && { next: { progress: next, isStart: last < 0 } }),
        ...(review && { review }),
        ...(nextReview && { nextReview }),
    };
};
