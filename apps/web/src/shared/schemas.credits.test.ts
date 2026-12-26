import { describe, expect, it } from 'vite-plus/test';
import {
    ExploreSetSummarySchema,
    PublicStudysetSchema,
    StudysetSchema,
} from './schemas';

const credit = {
    provider: 'openstax',
    title: 'Biology 2e',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    url: 'https://openstax.org/books/biology-2e/pages/1-introduction',
};

// zod drops keys a schema doesn't list, which would hide the credit.
describe('textbook credits in set schemas', () => {
    it.each([
        ['own sets', StudysetSchema],
        ['public sets', PublicStudysetSchema],
        ['Explore cards', ExploreSetSummarySchema],
    ])('%s keep readable credits and drop the rest', (_name, schema) => {
        const { credits } = schema.shape;
        const bad = { ...credit, url: 'https://example.com/' };
        expect(credits.parse([credit, bad])).toEqual([credit]);
        expect(credits.parse('nope')).toBeUndefined();
        expect(credits.parse(undefined)).toBeUndefined();
    });
});
