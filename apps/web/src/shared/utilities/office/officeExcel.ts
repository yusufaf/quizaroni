import writeExcelFile, { type CellObject } from 'write-excel-file/browser';
import { cutText, type OfficeFileBuilder, toOfficeSet } from './officeText';

type TextCell = CellObject & { value: string };

const MAX_CELL_LENGTH = 32_767;
const LINE_HEIGHT = 15;
const MAX_ROW_HEIGHT = 409;

// Chinese, Japanese and Korean characters and emoji take about two columns.
const WIDE =
    /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFF00-\uFF60]/g;

const lineCount = (text: string, columnWidth: number): number =>
    text.split('\n').reduce((lines, line) => {
        // An emoji is already two UTF-16 units long.
        const width = line.length + (line.match(WIDE)?.length ?? 0);
        // Words wrap whole, so a line rarely fills its column.
        return lines + Math.max(1, Math.ceil(width / (columnWidth * 0.85)));
    }, 0);

// Excel on the web shows one line of a wrapped cell unless its row has a
// height. A row of single lines keeps the default height.
const fitRow = (cells: (TextCell | null)[], widths: number[]) => {
    const lines = Math.max(
        ...cells.map((cell, i) =>
            cell ? lineCount(cell.value, widths[i]!) : 1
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
        [30, 60, 24, 12, ...(includeNotes ? [40] : [])],
        [
            [
                'Term',
                'Definition',
                'Categories',
                'Important',
                ...(includeNotes ? ['Notes'] : []),
            ].map(header),
            ...cards.map((card) => [
                text(card.term),
                text(card.definition),
                text(card.categories.join(', ')),
                text(card.important ? 'Yes' : ''),
                ...(includeNotes ? [text(card.notes.join('\n'))] : []),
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
