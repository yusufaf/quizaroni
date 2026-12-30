import type { TextbookCredit } from '@quizaroni/shared-types';

export const bookCredit = (
    slug: string,
    title = `Book ${slug}`
): TextbookCredit => ({
    provider: 'openstax',
    title,
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    url: `https://openstax.org/books/${slug}/pages/1-introduction`,
});

export const SPANISH_CREDIT: TextbookCredit = {
    provider: 'uiowa',
    title: 'Semillas: Elementary Spanish I',
    authors:
        'Gabriela Olivares, eden jones, Rachel Klevar and Giovanni Zimotti',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    url: 'https://pressbooks.uiowa.edu/elementary-spanish-i/',
};

export const PHRASEBOOK_CREDIT: TextbookCredit = {
    provider: 'wikivoyage',
    title: 'French phrasebook',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    url: 'https://en.wikivoyage.org/wiki/French_phrasebook',
};

export const bookCredits = (count: number): TextbookCredit[] =>
    Array.from({ length: count }, (_, i) => bookCredit(`b${i + 1}`));
