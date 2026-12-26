import writeExcelFile, { type CellObject } from 'write-excel-file/browser';
import { SOURCE_CSV_HEADER } from 'shared/constants';
import {
    cleanText,
    cutText,
    lineCount,
    type OfficeFileBuilder,
    toOfficeSet,
} from './officeText';
import { sourceLines } from '../textbookSources';

type TextCell = CellObject & { value: string };

const MAX_CELL_LENGTH = 32_767;
const LINE_HEIGHT = 15;
const MAX_ROW_HEIGHT = 409;

// Excel on the web shows one line of a wrapped cell unless its row has a
// height. A row of single lines keeps the default height.
const fitRow = (cells: (TextCell | null)[], widths: number[]) => {
    const lines = Math.max(
        ...cells.map((cell, i) =>
            // Words wrap whole, so a line rarely fills its column.
            cell ? lineCount(cell.value, widths[i]! * 0.85) : 1
        )
    );
    if (lines === 1) return cells;
    const height = Math.min(lines * LINE_HEIGHT, MAX_ROW_HEIGHT);
    return cells.map((cell) => cell && { ...cell, height });
};

const header = (value: string): TextCell => ({
    value,
    type: String,
    fontWeight: 'bold',
    alignVertical: 'top',
});

export const buildExcelFile: OfficeFileBuilder = async (studyset, options) => {
    const { includeMetadata, includeNotes, downloadedOn } = options;
    const { title, description, labels, cards } = toOfficeSet(studyset);
    const source = sourceLines(studyset.credits).join('\n');
    let truncated = false;

    // An explicit String type keeps `=SUM(1)` and `-ar` as text.
    const text = (value: string): TextCell | null => {
        if (!value) return null;
        const fitted = cutText(value, MAX_CELL_LENGTH);
        if (fitted !== value) truncated = true;
        return {
            value: fitted,
            type: String,
            wrap: true,
            alignVertical: 'top',
        };
    };

    const toSheet = (
        sheet: string,
        widths: number[],
        rows: (TextCell | null)[][]
    ) => ({
        sheet,
        data: rows.map((row) => fitRow(row, widths)),
        columns: widths.map((width) => ({ width })),
    });

    // The CSV importer finds Term and Definition by name, so a sheet saved as
    // CSV can be imported back. That's why the headers aren't translated.
    const cardSheet = toSheet(
        'Cards',
        [
            30,
            60,
            24,
            12,
            ...(includeNotes ? [40] : []),
            ...(source ? [60] : []),
        ],
        [
            [
                'Term',
                'Definition',
                'Categories',
                'Important',
                ...(includeNotes ? ['Notes'] : []),
                ...(source ? [SOURCE_CSV_HEADER] : []),
            ].map(header),
            ...cards.map((card) => [
                text(card.term),
                text(card.definition),
                text(card.categories.join(', ')),
                text(card.important ? 'Yes' : ''),
                ...(includeNotes ? [text(card.notes.join('\n'))] : []),
                ...(source ? [text(cleanText(source))] : []),
            ]),
        ]
    );
    const sheets = [{ ...cardSheet, stickyRowsCount: 1 }];

    if (includeMetadata) {
        const detailSheet = toSheet(
            'Set details',
            [18, 60],
            [
                [header('Title'), text(title)],
                [header('Description'), text(description)],
                [header('Labels'), text(labels.join(', '))],
                [header('Downloaded on'), text(downloadedOn)],
            ]
        );
        sheets.push({ ...detailSheet, stickyRowsCount: 0 });
    }

    // Without a font here, bold cells fall back to a different one.
    const blob = await writeExcelFile(sheets, {
        worker: false,
        fontFamily: 'Calibri',
        fontSize: 11,
    }).toBlob();
    return { blob, truncated };
};
