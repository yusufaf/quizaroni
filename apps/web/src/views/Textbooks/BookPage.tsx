import { type ReactNode, type RefObject, useRef } from 'react';
import { Container, Link, Typography } from '@mui/material';
import type { Textbook } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { isHttpStatus } from 'state/api/apiClient';
import { useTextbook } from 'state/api/textbooksAPI';
import NotFound from 'views/NotFound/NotFound';
import TextbooksUnavailable from './TextbooksUnavailable';

export const bookPath = (slug: string) => `/textbooks/${slug}`;

type Props = {
    /** The page's heading, or null when the book has no such page. */
    title: (book: Textbook) => string | null;
    /** The browser tab's title, when it says more than the heading. */
    tabTitle?: (book: Textbook) => string | undefined;
    /** Set when the heading is the book's own text, not the app's. */
    titleLang?: 'en';
    /** Whether the link at the top goes to the book, not the list of books. */
    backToBook?: boolean;
    children: (
        book: Textbook,
        headingRef: RefObject<HTMLHeadingElement>
    ) => ReactNode;
};

/** What the pages of one book share: its loading, heading and way back. */
const BookPage = ({
    title,
    tabTitle,
    titleLang,
    backToBook = false,
    children,
}: Props) => {
    const { t } = useTranslation();
    const { slug = '' } = useParams();
    const query = useTextbook(slug);
    const book = query.data;
    const heading = book && title(book);
    const headingRef = useRef<HTMLHeadingElement>(null);
    useBrowserTitle(
        (book && tabTitle?.(book)) ?? heading ?? t('textbooks.title')
    );
    if (isHttpStatus(query.error, 404) || heading === null) return <NotFound />;

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            {backToBook && book ? (
                <Link component={RouterLink} to={bookPath(slug)} lang="en">
                    {book.title}
                </Link>
            ) : (
                <Link component={RouterLink} to="/textbooks">
                    {t('textbooks.allBooks')}
                </Link>
            )}
            <Typography
                variant="h4"
                component="h1"
                lang={book && titleLang}
                ref={headingRef}
                tabIndex={-1}
                sx={{
                    mt: 1,
                    mb: book ? 1 : 2,
                    overflowWrap: 'anywhere',
                    '&:focus': { outline: 'none' },
                }}
            >
                {heading ?? t('textbooks.title')}
            </Typography>
            {book ? (
                children(book, headingRef)
            ) : (
                <TextbooksUnavailable query={query} headingRef={headingRef} />
            )}
        </Container>
    );
};

export default BookPage;
