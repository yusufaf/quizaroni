// @vitest-environment jsdom
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vite-plus/test';
import type { Card, Studyset } from 'shared/types';
import { bookCredits } from '../../../testing/textbookCredits';
import { buildWordFile } from './officeWord';

const setOf = (cards: Partial<Card>[], fields: object = {}) =>
    ({
        title: 'French',
        description: 'Basics\nWeek 1',
        labels: ['a', 'b'],
        cards,
        ...fields,
    }) as unknown as Studyset;

const build = async (
    studyset: Studyset,
    options: { includeMetadata?: boolean; includeNotes?: boolean } = {}
) => {
    const { blob, truncated } = await buildWordFile(studyset, {
        includeMetadata: false,
        includeNotes: false,
        downloadedOn: 'today',
        ...options,
    });
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const xml = new DOMParser().parseFromString(
        strFromU8(files['word/document.xml']!),
        'application/xml'
    );
    const all = (parent: Document | Element, tag: string) => [
        ...parent.getElementsByTagName(tag),
    ];
    const lines = (parent: Document | Element) =>
        all(parent, 'w:p').map((p) => p.textContent);
    const rows = all(xml, 'w:tr').map((row) => all(row, 'w:tc').map(lines));
    return { xml, all, lines, rows, files, truncated };
};

describe('buildWordFile', () => {
    it('puts the title in a heading and each card in a table row', async () => {
        const { xml, all, lines, rows, files, truncated } = await build(
            setOf([
                { term: '=SUM(1) & <b>', definition: 'one\r\ntwo\n' },
                { term: '日本語😀', definition: 'a\u0000b' },
            ])
        );

        expect(all(xml, 'parsererror')).toHaveLength(0);
        expect(lines(xml)[0]).toBe('French');
        expect(all(xml, 'w:pStyle')[0]!.getAttribute('w:val')).toBe('Heading1');
        expect(rows).toEqual([
            [['Term'], ['Definition']],
            [['=SUM(1) & <b>'], ['one', 'two', '']],
            [['日本語😀'], ['ab']],
        ]);
        expect(
            all(xml, 'w:tblHeader').map((flag) => flag.getAttribute('w:val'))
        ).toEqual([null, 'off', 'off']);
        expect(
            all(xml, 'w:cantSplit').map((flag) => flag.getAttribute('w:val'))
        ).toEqual([null, 'off', 'off']);
        const properties = strFromU8(files['docProps/core.xml']!);
        expect(properties).toContain('>French<');
        expect(properties).toContain('>Quizaroni<');
        expect(truncated).toBe(false);
    });

    it("uses the set's own names for its columns", async () => {
        const { rows } = await build(
            setOf([], { metadata: { terminology: 'Question/Answer' } })
        );
        expect(rows).toEqual([[['Question'], ['Answer']]]);
    });

    it('adds notes under the definition only when asked', async () => {
        const cards = [
            {
                term: 't',
                definition: 'd',
                notes: [{ text: 'n1' }, { text: 'n2' }],
            },
            { term: 'no notes', definition: 'field' },
        ] as Partial<Card>[];

        expect((await build(setOf(cards))).rows[1]).toEqual([['t'], ['d']]);
        const { rows } = await build(setOf(cards), { includeNotes: true });
        expect(rows.slice(1)).toEqual([
            [['t'], ['d', 'n1', 'n2']],
            [['no notes'], ['field']],
        ]);
    });

    it('adds the details under the title only when asked', async () => {
        const { xml, lines } = await build(setOf([]), {
            includeMetadata: true,
        });
        expect(lines(xml).slice(0, 5)).toEqual([
            'French',
            'Basics',
            'Week 1',
            'Labels: a, b',
            'Downloaded on: today',
        ]);
        const plain = await build(setOf([]));
        expect(plain.lines(plain.xml)).not.toContain('Labels: a, b');
    });
});

describe('textbook credits in Word', () => {
    const footers = (files: Record<string, Uint8Array>) =>
        Object.entries(files)
            .filter(([name]) => /^word\/footer\d+\.xml$/.test(name))
            .map(([, content]) => strFromU8(content))
            .join('');

    it('are in the page footer, or listed at the end when there are many', async () => {
        const cards = [{ term: 'a', definition: 'b' }];
        const none = await build(setOf(cards));
        expect(footers(none.files)).toBe('');

        const few = await build(setOf(cards, { credits: bookCredits(2) }));
        expect(footers(few.files)).toContain('/books/b2/');
        expect(few.lines(few.xml)).not.toContain('Sources');

        const many = await build(setOf(cards, { credits: bookCredits(5) }));
        expect(footers(many.files)).toContain('5 OpenStax books');
        const lines = many.lines(many.xml);
        expect(lines).toContain('Sources');
        expect(lines.at(-1)).toContain('/books/b5/');
    });
});
