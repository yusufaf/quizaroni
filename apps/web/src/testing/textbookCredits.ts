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

export const bookCredits = (count: number): TextbookCredit[] =>
    Array.from({ length: count }, (_, i) => bookCredit(`b${i + 1}`));
