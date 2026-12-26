import {
    Document,
    ExternalHyperlink,
    Footer,
    HeadingLevel,
    type IRunOptions,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableLayoutType,
    TableRow,
    TextRun,
    WidthType,
} from 'docx';
import { getTerminology } from '../terminology';
import { pageSources, type SourceLine } from '../textbookSources';
import { cleanText, type OfficeFileBuilder, toOfficeSet } from './officeText';

// US Letter, like the PDFs, in twentieths of a point. The columns fill the
// width between the one-inch margins.
const PAGE_SIZE = { width: 12_240, height: 15_840 };
const COLUMN_WIDTHS = [3120, 6240];

// One paragraph per line, so each line can be edited or styled by itself.
const paragraphs = (text: string, run: IRunOptions = {}): Paragraph[] =>
    text.split('\n').map(
        (line) =>
            new Paragraph({
                children: [new TextRun({ ...run, text: line })],
            })
    );

const detail = (label: string, value: string): Paragraph =>
    new Paragraph({
        children: [
            new TextRun({ text: `${label}: `, bold: true }),
            new TextRun(value),
        ],
    });

const source = ({ text, url }: SourceLine, size?: number): Paragraph => {
    const run = new TextRun({ text: cleanText(text), size });
    return new Paragraph({
        children: [
            url ? new ExternalHyperlink({ link: url, children: [run] }) : run,
        ],
    });
};

const row = (cells: Paragraph[][], isHeader = false): TableRow =>
    new TableRow({
        tableHeader: isHeader,
        // Word can hide the end of an unsplittable row taller than a page.
        cantSplit: isHeader,
        children: cells.map(
            (children, i) =>
                new TableCell({
                    children,
                    width: { size: COLUMN_WIDTHS[i]!, type: WidthType.DXA },
                    shading: isHeader
                        ? { type: ShadingType.CLEAR, fill: 'E7E6E6' }
                        : undefined,
                })
        ),
    });

export const buildWordFile: OfficeFileBuilder = async (studyset, options) => {
    const { includeMetadata, includeNotes, downloadedOn } = options;
    const { title, description, labels, cards } = toOfficeSet(studyset);

    const sources = pageSources(studyset.credits);

    const details = includeMetadata
        ? [
              ...(description ? paragraphs(description) : []),
              ...(labels.length ? [detail('Labels', labels.join(', '))] : []),
              detail('Downloaded on', downloadedOn),
              new Paragraph(''),
          ]
        : [];

    const table = new Table({
        columnWidths: COLUMN_WIDTHS,
        layout: TableLayoutType.FIXED,
        width: { size: 100, type: WidthType.PERCENTAGE },
        margins: { top: 80, bottom: 80, left: 115, right: 115 },
        rows: [
            row(
                getTerminology(studyset).map((name) =>
                    paragraphs(cleanText(name), { bold: true })
                ),
                true
            ),
            ...cards.map((card) =>
                row([
                    paragraphs(card.term),
                    [
                        ...paragraphs(card.definition),
                        ...(includeNotes ? card.notes : []).flatMap((note) =>
                            paragraphs(note, { italics: true })
                        ),
                    ],
                ])
            ),
        ],
    });

    const document = new Document({
        title,
        creator: 'Quizaroni',
        lastModifiedBy: 'Quizaroni',
        styles: {
            default: { document: { run: { font: 'Calibri', size: 22 } } },
        },
        sections: [
            {
                properties: { page: { size: PAGE_SIZE } },
                ...(sources.page.length > 0 && {
                    footers: {
                        default: new Footer({
                            children: sources.page.map((line) =>
                                source(line, 14)
                            ),
                        }),
                    },
                }),
                children: [
                    new Paragraph({
                        text: title,
                        heading: HeadingLevel.HEADING_1,
                        spacing: { after: 200 },
                    }),
                    ...details,
                    table,
                    ...(sources.end.length > 0
                        ? [
                              new Paragraph({
                                  text: 'Sources',
                                  heading: HeadingLevel.HEADING_2,
                                  spacing: { before: 200, after: 100 },
                              }),
                              ...sources.end.map((line) => source(line)),
                          ]
                        : []),
                ],
            },
        ],
    });
    return { blob: await Packer.toBlob(document), truncated: false };
};
