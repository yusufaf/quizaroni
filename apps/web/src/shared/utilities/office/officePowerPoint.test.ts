// @vitest-environment jsdom
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vite-plus/test';
import type { Card, Studyset } from 'shared/types';
import { bookCredits } from '../../../testing/textbookCredits';
import { buildPowerPointFile } from './officePowerPoint';

const setOf = (cards: Partial<Card>[]) =>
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
    const { blob } = await buildPowerPointFile(studyset, {
        includeMetadata: false,
        includeNotes: false,
        downloadedOn: 'today',
        ...options,
    });
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const parse = (name: string) => {
        const xml = new DOMParser().parseFromString(
            strFromU8(files[name]!),
            'application/xml'
        );
        expect(xml.getElementsByTagName('parsererror')).toHaveLength(0);
        return xml;
    };
    // Each text box on a slide, as its placeholder type and its lines.
    const shapes = (name: string) =>
        [...parse(name).getElementsByTagName('p:sp')].map((shape) => ({
            type: shape.getElementsByTagName('p:ph')[0]?.getAttribute('type'),
            lines: [...shape.getElementsByTagName('a:p')].map((line) =>
                line.textContent.trim()
            ),
        }));
    const count = Object.keys(files).filter((name) =>
        /^ppt\/slides\/slide\d+\.xml$/.test(name)
    ).length;
    const slides = Array.from({ length: count }, (_, i) =>
        shapes(`ppt/slides/slide${i + 1}.xml`)
    );
    const notes = (slide: number) =>
        shapes(`ppt/notesSlides/notesSlide${slide}.xml`).find(
            ({ type }) => type === 'body'
        )!.lines;
    return { files, slides, notes };
};

describe('buildPowerPointFile', () => {
    it('makes a cover, then a term and a definition slide per card', async () => {
        const { files, slides } = await build(
            setOf([
                { term: '=SUM(1) & <b>', definition: 'one\r\ntwo\n' },
                { term: '日本語😀', definition: 'a\u0000b' },
            ])
        );

        expect(slides[0]![0]).toEqual({ type: 'title', lines: ['French'] });
        expect(slides.slice(1)).toEqual([
            [{ type: 'title', lines: ['=SUM(1) & <b>'] }],
            [
                { type: 'title', lines: ['=SUM(1) & <b>'] },
                { type: 'body', lines: ['one', 'two'] },
            ],
            [{ type: 'title', lines: ['日本語😀'] }],
            [
                { type: 'title', lines: ['日本語😀'] },
                { type: 'body', lines: ['ab'] },
            ],
        ]);
        const properties = strFromU8(files['docProps/core.xml']!);
        expect(properties).toContain('<dc:title>French</dc:title>');
        expect(properties).toContain('<dc:creator>Quizaroni</dc:creator>');
    });

    it('shows a long title in full, with no empty box under it', async () => {
        const title =
            'AP European History Unit 4: Scientific Revolution and Enlightenment';
        const { slides } = await build({ ...setOf([]), title });
        expect(slides).toEqual([[{ type: 'title', lines: [title] }]]);
    });

    it('shortens a long term at the top of its definition slide', async () => {
        const term = 'a long term '.repeat(8).trim();
        const { slides } = await build(setOf([{ term, definition: 'd' }]));
        const heading = slides.at(-1)![0]!.lines[0]!;
        expect(heading).toMatch(/^a long term .*…$/);
        expect(heading.length).toBeLessThanOrEqual(50);
    });

    it('puts notes in the speaker notes only when asked', async () => {
        const cards = [
            {
                term: 't',
                definition: 'd',
                notes: [{ text: 'n1\nn2' }, { text: '<n3>' }],
            },
            { term: 'no notes', definition: 'field' },
        ] as Partial<Card>[];

        expect((await build(setOf(cards))).notes(3)).toEqual(['']);
        const { notes } = await build(setOf(cards), { includeNotes: true });
        expect(notes(3)).toEqual(['n1', 'n2', '<n3>']);
        expect(notes(5)).toEqual(['']);
    });

    it('puts the details on the cover only when asked', async () => {
        const { slides } = await build(setOf([]), { includeMetadata: true });
        expect(slides).toHaveLength(1);
        expect(slides[0]![1]!.lines).toEqual([
            'Basics',
            'Labels: a, b',
            'Downloaded on: today',
        ]);
        const plain = await build(setOf([]));
        expect(JSON.stringify(plain.slides)).not.toContain('Labels');
    });
});

describe('textbook credits in PowerPoint', () => {
    const textOf = (slide: { lines: string[] }[]) =>
        slide.flatMap(({ lines }) => lines).join('\n');
    const cards = [{ term: 'a', definition: 'b' }];

    it('are on every slide', async () => {
        const { slides } = await build({
            ...setOf(cards),
            credits: bookCredits(2),
        });
        expect(slides).toHaveLength(3);
        for (const slide of slides) {
            expect(textOf(slide)).toContain('/books/b1/');
            expect(textOf(slide)).toContain('/books/b2/');
        }
    });

    it('are listed at the end when there are many', async () => {
        const { slides } = await build({
            ...setOf(cards),
            credits: bookCredits(5),
        });
        for (const slide of slides) {
            expect(textOf(slide)).toContain('5 OpenStax books');
        }
        const list = slides.slice(3).map(textOf).join('\n');
        for (const { url } of bookCredits(5)) expect(list).toContain(url);
    });
});
