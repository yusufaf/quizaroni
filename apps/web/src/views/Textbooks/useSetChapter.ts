import { useMemo } from 'react';
import {
    chapterName,
    type Textbook,
    type TextbookChapter,
    textbookSlug,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import type { StudiedSet } from 'shared/types';
import { useTextbook, useTextbooksEnabled } from 'state/api/textbooksAPI';
import { bookPath } from './BookPage';
import { chapterOf } from './courseProgress';

type SetChapter = { book: Textbook; chapter: TextbookChapter };

const slugOf = ({ metadata, credits }: StudiedSet): string | undefined => {
    if (metadata?.textbook) return metadata.textbook.slug;
    // A set from several books isn't one chapter.
    const [credit, ...others] = credits ?? [];
    return credit && others.length === 0 ? textbookSlug(credit) : undefined;
};

/** The textbook chapter a set is for. Undefined for any other set. */
export const useSetChapter = (
    studyset: StudiedSet | undefined
): SetChapter | undefined => {
    const slug = studyset && slugOf(studyset);
    const isEnabled = useTextbooksEnabled({ enabled: !!slug });
    const { data: book } = useTextbook(slug ?? '', {
        enabled: isEnabled && !!slug,
    });
    return useMemo(() => {
        if (!studyset || !book) return undefined;
        const number = chapterOf(studyset, book);
        const chapter = book.chapters.find((c) => c.number === number);
        return chapter && { book, chapter };
    }, [studyset, book]);
};

/** Where to go once nothing is left in a chapter's set. */
export type NextChapter = { label: string; path: string };

export const useNextChapter = (
    studyset: StudiedSet | undefined
): NextChapter | undefined => {
    const { t } = useTranslation();
    const current = useSetChapter(studyset);
    if (!current) return undefined;
    const { book, chapter } = current;
    const next = book.chapters[book.chapters.indexOf(chapter) + 1];
    return next
        ? {
              label: t('textbooks.nextChapter', {
                  title: chapterName(next),
              }),
              path: `${bookPath(book.slug)}/${next.number}`,
          }
        : {
              label: t('textbooks.backToBook', { title: book.title }),
              path: bookPath(book.slug),
          };
};
