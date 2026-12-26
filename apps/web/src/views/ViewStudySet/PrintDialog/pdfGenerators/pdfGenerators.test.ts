import jsPDF from 'jspdf';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Card, PrintConfig, Studyset } from 'shared/types';
import { randomUUID } from 'shared/utilities/uuid';
import { drawCanvasText } from './canvasText';
import { getPdfGenerator } from '.';

// jsdom has no canvas to draw on.
vi.mock('./canvasText', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./canvasText')>()),
    measureCanvasText: (text: string) => text.length * 6,
    drawCanvasText: vi.fn(() => ({
        dataURL:
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        width: 10,
        height: 10,
    })),
}));

const card = (term: string, definition: string): Card => ({
    cardUUID: randomUUID(),
    term,
    definition,
    categories: [],
    files: [],
    notes: [],
    important: false,
});

const print = async (layout: PrintConfig['layout'], cards: Card[]) => {
    const studyset = {
        title: 'Test',
        description: '',
        cards,
        metadata: {},
    } as unknown as Studyset;
    const doc: jsPDF = await getPdfGenerator(layout).generate(studyset, cards, {
        layout,
        includeNotes: false,
        includeFiles: false,
        includeCategories: false,
        showColors: false,
        importantOnly: false,
    });
    return doc.output();
};

const drawn = () =>
    vi.mocked(drawCanvasText).mock.calls.map(([text]) => text);

afterEach(() => vi.clearAllMocks());

it('repeats the card header when a list card runs over several pages', async () => {
    const pdf = await print('list', [card('long', 'lorem ipsum '.repeat(700))]);

    const pages = pdf.match(/\/Type \/Page\b/g)!.length;
    expect(pages).toBeGreaterThan(2);
    expect(pdf.match(/\(Card 1\)/g)!.length).toBeGreaterThanOrEqual(pages - 1);
});

it('centers text the same whether its accents are combined or not', async () => {
    const combined = await print('flashcard', [card('José', 'b')]);
    const separate = await print('flashcard', [card('Jose\u0301', 'b')]);
    const position = (pdf: string) => /\n(.*) Td\n\(José\)/.exec(pdf)?.[1];

    expect(position(combined)).toBeDefined();
    expect(position(separate)).toBe(position(combined));
});

describe.each(['list', 'grid', 'flashcard'] as const)('%s PDF', (layout) => {
    it('prints quotes and dashes as text', async () => {
        const pdf = await print(layout, [card('it’s', '“a” – b')]);

        expect(pdf).toContain('(it\x92s)');
        expect(pdf).toContain('(\x93a\x94 \x96 b)');
        expect(drawn()).toEqual([]);
    });

    it('draws only the lines the built-in fonts lack', async () => {
        const pdf = await print(layout, [card('water', 'H₂O\nplain line')]);

        expect(drawn()).toEqual(['H₂O']);
        expect(pdf).toContain('(water)');
        expect(pdf).toContain('(plain line)');
    });
});
