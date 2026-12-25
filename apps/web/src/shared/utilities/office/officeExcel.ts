import writeExcelFile, {
    type CellObject,
    type Row,
} from 'write-excel-file/browser';
import { cutText, type OfficeFileBuilder, toOfficeSet } from './officeText';

const MAX_CELL_LENGTH = 32_767;

const header = (value: string): CellObject => ({
    value,
    type: String,
    fontWeight: 'bold',
});

export const buildExcelFile: OfficeFileBuilder = async (studyset, options) => {
    const { includeMetadata, includeNotes, downloadedOn } = options;
    const { title, description, labels, cards } = toOfficeSet(studyset);
    let truncated = false;

    // An explicit String type keeps `=SUM(1)` and `-ar` as text.
    const text = (value: string): CellObject | null => {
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

    // The CSV importer finds these two columns by name, so a sheet saved as
    // CSV can be imported back. That's why they aren't translated.
    const headerRow: Row = [
        'Term',
        'Definition',
        'Categories',
        'Important',
        ...(includeNotes ? ['Notes'] : []),
    ].map(header);

    const cardRows = cards.map((card): Row => [
        text(card.term),
        text(card.definition),
        text(card.categories.join(', ')),
        text(card.important ? 'Yes' : ''),
        ...(includeNotes ? [text(card.notes.join('\n'))] : []),
    ]);

    const sheets = [
        {
            sheet: 'Cards',
            data: [headerRow, ...cardRows],
            columns: [30, 60, 24, 12, ...(includeNotes ? [40] : [])].map(
                (width) => ({ width })
            ),
            stickyRowsCount: 1,
        },
        ...(includeMetadata
            ? [
                  {
                      sheet: 'Set details',
                      data: [
                          [header('Title'), text(title)],
                          [header('Description'), text(description)],
                          [header('Labels'), text(labels.join(', '))],
                          [header('Downloaded on'), text(downloadedOn)],
                      ],
                      columns: [{ width: 18 }, { width: 60 }],
                  },
              ]
            : []),
    ];

    // Without a font here, bold cells fall back to a different one.
    const blob = await writeExcelFile(sheets, {
        worker: false,
        fontFamily: 'Calibri',
        fontSize: 11,
    }).toBlob();
    return { blob, truncated };
};
