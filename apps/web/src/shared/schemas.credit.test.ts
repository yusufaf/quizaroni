import { describe, expect, it } from 'vite-plus/test';
import { CardFileMetadataSchema, PublicCardFileSchema } from './schemas';

const credit = {
    provider: 'wikimedia',
    title: 'Cell',
    license: 'CC0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Cell.svg',
};
const shared = { association: 'term', signedURL: '/api/files/set/a' };
const file = { ...shared, key: 'set/a', name: 'a.png', size: 1 };

describe.each([
    ['CardFileMetadataSchema', CardFileMetadataSchema, file],
    ['PublicCardFileSchema', PublicCardFileSchema, shared],
])('%s', (_name, schema, value) => {
    it('keeps a credit, so the next save sends it back', () => {
        expect(schema.parse({ ...value, credit })).toEqual({
            ...value,
            credit,
        });
    });

    it('adds no credit where there is none', () => {
        expect(Object.keys(schema.parse(value))).not.toContain('credit');
    });

    it('keeps a type it knows or not, and never fails on a bad one', () => {
        for (const contentType of ['audio/wav', 'video/mp4']) {
            expect(schema.parse({ ...value, contentType }).contentType).toBe(
                contentType
            );
        }
        for (const contentType of [null, 7, {}]) {
            expect(schema.parse({ ...value, contentType }).contentType).toBe(
                undefined
            );
        }
    });

    it('keeps the image when its credit is bad', () => {
        for (const bad of [
            null,
            'x',
            { ...credit, sourceUrl: 'javascript:1' },
        ]) {
            expect(schema.parse({ ...value, credit: bad }).credit).toBe(
                undefined
            );
        }
    });
});
