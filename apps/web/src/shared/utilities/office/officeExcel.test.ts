import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vite-plus/test';
import type { Card, Studyset } from 'shared/types';
import { bookCredits } from '../../../testing/textbookCredits';
import { buildExcelFile } from './officeExcel';

const card = (fields: Partial<Card>): Card => ({
    term: 'term',
    definition: 'definition',
    cardUUID: 'card',
    categories: [],
    files: [],
    notes: [],
    important: false,
    ...fields,
});

const setOf = (cards: Card[]) =>
    ({
        title: 'French',
        description: 'Basics',
        labels: ['a', 'b'],
        cards,
    }) as unknown as Studyset;

const build = async (
    studyset: Studyset,
    options: { includeMetadata?: boolean; includeNotes?: boolean } = {}
) => {
    const { blob, truncated } = await buildExcelFile(studyset, {
        includeMetadata: false,
        includeNotes: false,
        downloadedOn: '2026-12-24 10:00',
        ...options,
    });
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const read = (name: string) => strFromU8(files[name]!);
    const strings = [
        ...read('xl/sharedStrings.xml').matchAll(/<t[^>]*>([^<]*)<\/t>/g),
    ].map(([, text]) => text);
    return { files, read, strings, truncated };
};

describe('buildExcelFile', () => {
    it('writes each card as text under a frozen header', async () => {
        const { read, strings, truncated } = await build(
            setOf([
                card({
                    term: '=SUM(1)',
                    definition: '-ar, "quoted"\r\nsecond line',
                    categories: ['x', 'y'],
                    important: true,
                }),
                card({ term: '日本語😀', definition: 'a\u0000b' }),
            ])
        );

        expect(strings).toEqual([
            'Term',
            'Definition',
            'Categories',
            'Important',
            '=SUM(1)',
            expect.stringMatching(
                /^-ar, (?:"|&quot;)quoted(?:"|&quot;)\nsecond line$/
            ),
            'x, y',
            'Yes',
            '日本語😀',
            'ab',
        ]);
        const sheet = read('xl/worksheets/sheet1.xml');
        expect(sheet).not.toContain('<f>');
        expect(sheet).toMatch(/<pane [^>]*ySplit="1"/);
        expect(truncated).toBe(false);
    });

    it('adds notes only when asked', async () => {
        const studyset = setOf([
            card({
                notes: [
                    { text: 'one', noteUUID: '1' },
                    { text: 'two', noteUUID: '2' },
                ],
            }),
        ]);
        expect((await build(studyset)).strings).not.toContain('Notes');
        const { strings } = await build(studyset, { includeNotes: true });
        expect(strings).toContain('Notes');
        expect(strings).toContain('one\ntwo');
    });

    it('puts metadata on its own sheet', async () => {
        expect(
            (await build(setOf([]))).files['xl/worksheets/sheet2.xml']
        ).toBeUndefined();
        const { read, strings } = await build(setOf([]), {
            includeMetadata: true,
        });
        expect(read('xl/workbook.xml')).toContain('name="Set details"');
        expect(strings).toEqual(
            expect.arrayContaining([
                'French',
                'Basics',
                'a, b',
                '2026-12-24 10:00',
            ])
        );
    });

    it("cuts text at Excel's cell limit and says so", async () => {
        const { strings, truncated } = await build(
            setOf([card({ definition: 'x'.repeat(32_766) + '😀' })])
        );
        expect(truncated).toBe(true);
        expect(strings).toContain('x'.repeat(32_766));
    });

    it('makes a row tall enough for its longest cell', async () => {
        const { read } = await build(
            setOf([
                card({}),
                card({ definition: 'one\ntwo\nthree' }),
                card({ definition: 'word '.repeat(40) }),
                card({ term: '語'.repeat(30) }),
                card({ definition: 'x\n'.repeat(100) }),
            ])
        );
        const heights = [
            ...read('xl/worksheets/sheet1.xml').matchAll(/<row ([^>]*)>/g),
        ].map(([, attributes]) =>
            Number(/ht="([\d.]+)"/.exec(attributes!)?.[1] ?? 0)
        );
        expect(heights).toEqual([0, 0, 45, 60, 45, 409]);
    });

    it('survives a card with missing fields', async () => {
        const { strings } = await build(
            setOf([{ term: 'only' } as unknown as Card]),
            { includeNotes: true }
        );
        expect(strings).toContain('only');
    });
});

it('credits textbooks in a Source column', async () => {
    const { strings } = await build({
        ...setOf([card({})]),
        credits: bookCredits(1),
    });
    expect(strings).toContain('Source');
    expect(strings.at(-1)).toContain('/books/b1/');
});
