import { Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import type { Studyset } from 'shared/types';
import { bookPath } from './BookPage';
import { positionIn } from './textbookSets';
import { useSetChapter } from './useSetChapter';

/** Leads from a chapter's set back to its book. Nothing for any other set. */
const SetChapterLink = ({ studyset }: { studyset: Studyset }) => {
    const { t } = useTranslation();
    const current = useSetChapter(studyset);
    if (!current) return null;
    const { book, chapter } = current;
    return (
        <Typography variant="body2" sx={{ mt: 1 }}>
            <Link
                component={RouterLink}
                to={bookPath(book.slug)}
                // The set's page clips an outline drawn outside the link.
                sx={{ '&:focus-visible': { outlineOffset: '-2px' } }}
            >
                {t('textbooks.chapterIn', {
                    ...positionIn(book, chapter),
                    title: book.title,
                })}
            </Link>
        </Typography>
    );
};

export default SetChapterLink;
