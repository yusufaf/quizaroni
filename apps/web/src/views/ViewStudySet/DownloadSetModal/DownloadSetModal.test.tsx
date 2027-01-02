// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import { Card, Studyset } from 'shared/types';
import {
    parseMarkdownCards,
    processImportedCards,
} from 'shared/utilities/importUtils';
import { bookCredits } from '../../../testing/textbookCredits';
import DownloadSetModal from './DownloadSetModal';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// Mocked wholesale for the reason given in ImportCardsModal.test.tsx.
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: DEFAULT_USER_RESPONSE }),
}));

const downloadFile = vi.hoisted(() => vi.fn());
vi.mock('shared/utilities/general', async (importOriginal) => ({
    ...(await importOriginal<typeof import('shared/utilities/general')>()),
    downloadFile,
}));

const excel = vi.hoisted(() => ({ build: vi.fn(), fail: false }));
vi.mock('shared/utilities/office/officeExcel', () => ({
    get buildExcelFile() {
        if (excel.fail) throw new Error('chunk is gone');
        return excel.build;
    },
}));

const buildWord = vi.hoisted(() => vi.fn());
vi.mock('shared/utilities/office/officeWord', () => ({
    buildWordFile: buildWord,
}));

const buildPowerPoint = vi.hoisted(() => vi.fn());
vi.mock('shared/utilities/office/officePowerPoint', () => ({
    buildPowerPointFile: buildPowerPoint,
}));

const toastWarning = vi.hoisted(() => vi.fn());
vi.mock('react-toastify', () => ({ toast: { warning: toastWarning } }));

beforeEach(() => {
    vi.clearAllMocks();
    excel.fail = false;
});

const card: Card = {
    term: 'bonjour',
    definition: 'hello',
    cardUUID: 'card-1',
    categories: ['greetings'],
    files: [],
    notes: [{ text: 'Used before evening', noteUUID: 'note-1' }],
    important: true,
    backgroundColor: '#112233',
    textColor: '#ffffff',
};

it('downloads a JSON set that imports back with its card data', () => {
    const studyset = {
        title: 'French',
        description: '',
        labels: [],
        cards: [card],
    } as unknown as Studyset;
    render(
        <ThemeProvider theme={createLightTheme()}>
            <DownloadSetModal open onClose={vi.fn()} studyset={studyset} />
        </ThemeProvider>
    );

    fireEvent.click(screen.getByLabelText('dialogs.download.includeNotes'));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.download' }));

    const { cards, error } = processImportedCards(
        downloadFile.mock.calls[0]?.[0] as string
    );
    expect(error).toBeNull();
    expect(cards).toEqual([
        {
            ...card,
            cardUUID: expect.any(String),
            notes: [
                { text: 'Used before evening', noteUUID: expect.any(String) },
            ],
        },
    ]);
});

describe('notes', () => {
    const modal = (open: boolean, cards: Card[] = [card]) => (
        <ThemeProvider theme={createLightTheme()}>
            <DownloadSetModal
                open={open}
                onClose={vi.fn()}
                studyset={
                    {
                        title: 'French',
                        description: '',
                        labels: [],
                        cards,
                    } as unknown as Studyset
                }
            />
        </ThemeProvider>
    );
    const notesBox = () =>
        screen.getByLabelText<HTMLInputElement>('dialogs.download.includeNotes');

    const downloadMarkdown = (notes: string[]) => {
        const noted = {
            ...card,
            notes: notes.map((text, i) => ({ text, noteUUID: `note-${i}` })),
        };
        const next = { ...card, term: 'merci', definition: 'thanks' };
        render(modal(true, [noted, next]));
        fireEvent.mouseDown(screen.getByRole('combobox'));
        fireEvent.click(screen.getByRole('option', { name: 'MD' }));
        fireEvent.click(notesBox());
        fireEvent.click(
            screen.getByRole('button', { name: 'buttons.download' })
        );
        return downloadFile.mock.calls[0]?.[0] as string;
    };

    it.each([
        ['two lines', 'one\ntwo', 'one\ntwo'],
        ['a blank line', 'one\n\ntwo', 'one\n\ntwo'],
        ['an old line break', 'one\rtwo', 'one\ntwo'],
        ['a bullet', 'one\n- two', 'one\n- two'],
        ['a card heading', 'one\n## Card 3\ntwo', 'one\n## Card 3\ntwo'],
        ['a field marker', 'one\n**Term:** two', 'one\n**Term:** two'],
    ])('come back from Markdown with %s', (_, text, expected) => {
        const { cards } = parseMarkdownCards(
            downloadMarkdown([text, 'last\nnote'])
        );
        expect(
            cards.map(({ term, definition, notes }) => ({
                term,
                definition,
                notes: notes.map((note) => note.text),
            }))
        ).toEqual([
            {
                term: 'bonjour',
                definition: 'hello',
                notes: [expected, 'last\nnote'],
            },
            {
                term: 'merci',
                definition: 'thanks',
                notes: ['Used before evening'],
            },
        ]);
    });

    it('leaves blank notes out of Markdown', () => {
        const [first] = downloadMarkdown(['', ' \n']).split('## Card 2');
        expect(first).not.toContain('**Notes:**');
    });

    it.each(['buttons.cancel', 'buttons.download'])(
        'are unticked again after %s',
        (button) => {
            const { rerender } = render(modal(true));
            fireEvent.click(notesBox());
            expect(notesBox().checked).toBe(true);
            fireEvent.click(screen.getByRole('button', { name: button }));
            rerender(modal(false));
            rerender(modal(true));
            expect(notesBox().checked).toBe(false);
        }
    );
});

describe('Office formats', () => {
    const french = {
        title: 'French',
        description: '',
        labels: [],
        cards: [card],
    } as unknown as Studyset;
    const onClose = vi.fn();
    const modal = (studyset: Studyset) => (
        <ThemeProvider theme={createLightTheme()}>
            <DownloadSetModal open onClose={onClose} studyset={studyset} />
        </ThemeProvider>
    );
    const downloadButton = () =>
        screen.getByRole('button', { name: 'buttons.download' });
    const startExcel = () => {
        fireEvent.mouseDown(screen.getByRole('combobox'));
        fireEvent.click(screen.getByRole('option', { name: 'Excel (.xlsx)' }));
        fireEvent.click(downloadButton());
    };
    const file = { blob: new Blob(['x']), truncated: false };

    it('builds the file, names it after a set that loaded late, and closes', async () => {
        excel.build.mockResolvedValue({ ...file, truncated: true });
        const { rerender } = render(modal({} as Studyset));
        rerender(modal(french));
        startExcel();

        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(excel.build).toHaveBeenCalledWith(
            french,
            expect.objectContaining({
                includeMetadata: false,
                includeNotes: false,
            })
        );
        expect(downloadFile).toHaveBeenCalledWith(
            file.blob,
            'French_Studyset.xlsx',
            expect.stringContaining('spreadsheetml')
        );
        expect(toastWarning).toHaveBeenCalledWith('dialogs.download.textCut');
    });

    it('builds a Word file when Word is chosen', async () => {
        buildWord.mockResolvedValue(file);
        render(modal(french));
        fireEvent.mouseDown(screen.getByRole('combobox'));
        fireEvent.click(screen.getByRole('option', { name: 'Word (.docx)' }));
        fireEvent.click(downloadButton());

        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(downloadFile).toHaveBeenCalledWith(
            file.blob,
            'French_Studyset.docx',
            expect.stringContaining('wordprocessingml')
        );
        expect(excel.build).not.toHaveBeenCalled();
    });

    it('explains the PowerPoint limit instead of downloading', async () => {
        buildPowerPoint.mockResolvedValue(file);
        const choosePowerPoint = () => {
            fireEvent.mouseDown(screen.getByRole('combobox'));
            fireEvent.click(
                screen.getByRole('option', { name: 'PowerPoint (.pptx)' })
            );
        };
        const withCards = (length: number) => ({
            ...french,
            cards: Array.from({ length }, () => card),
        });
        const { rerender } = render(modal(withCards(501)));
        choosePowerPoint();

        expect(screen.getByRole('alert').textContent).toBe(
            'dialogs.download.tooManyCards'
        );
        expect(downloadButton().getAttribute('aria-disabled')).toBe('true');
        fireEvent.click(downloadButton());
        expect(screen.getByRole('status').textContent).toBe('');

        rerender(modal(withCards(500)));
        expect(screen.queryByRole('alert')).toBeNull();
        fireEvent.click(downloadButton());
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(buildPowerPoint).toHaveBeenCalledTimes(1);
        expect(downloadFile).toHaveBeenCalledWith(
            file.blob,
            'French_Studyset.pptx',
            expect.stringContaining('presentationml')
        );
    });

    it('ignores more clicks while building, and downloads nothing once closed', async () => {
        let finish: (value: typeof file) => void = () => {};
        excel.build.mockReturnValue(
            new Promise<typeof file>((resolve) => {
                finish = resolve;
            })
        );
        render(modal(french));
        startExcel();
        await waitFor(() => expect(excel.build).toHaveBeenCalled());

        expect(screen.getByRole('status').textContent).toBe(
            'dialogs.download.preparing'
        );
        expect(downloadButton().getAttribute('aria-disabled')).toBe('true');
        for (const checkbox of screen.getAllByRole('checkbox')) {
            expect((checkbox as HTMLInputElement).disabled).toBe(true);
        }
        fireEvent.click(downloadButton());
        fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
        await act(async () => finish(file));

        expect(excel.build).toHaveBeenCalledTimes(1);
        expect(downloadFile).not.toHaveBeenCalled();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['load', 'dialogs.download.loadFailed'],
        ['build', 'dialogs.download.buildFailed'],
    ])('stays open and says so when the %s fails', async (stage, message) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        excel.fail = stage === 'load';
        excel.build.mockRejectedValue(new Error('no'));
        render(modal(french));
        startExcel();

        expect((await screen.findByRole('alert')).textContent).toBe(message);
        expect(onClose).not.toHaveBeenCalled();
        expect(downloadButton().getAttribute('aria-disabled')).toBe('false');
    });
});

describe('textbook credits', () => {
    const credits = bookCredits(2);
    const download = (format: string, withMetadata: boolean) => {
        render(
            <ThemeProvider theme={createLightTheme()}>
                <DownloadSetModal
                    open
                    onClose={vi.fn()}
                    studyset={
                        {
                            title: 'French',
                            description: '',
                            labels: [],
                            cards: [card],
                            credits,
                        } as unknown as Studyset
                    }
                />
            </ThemeProvider>
        );
        fireEvent.mouseDown(screen.getByRole('combobox'));
        fireEvent.click(screen.getByRole('option', { name: format }));
        if (withMetadata) {
            fireEvent.click(
                screen.getByLabelText('dialogs.download.includeMetadata')
            );
        }
        fireEvent.click(
            screen.getByRole('button', { name: 'buttons.download' })
        );
        return downloadFile.mock.calls[0]?.[0] as string;
    };

    describe.each([false, true])('with metadata %s', (withMetadata) => {
        it.each(['JSON', 'CSV', 'MD', 'TXT', 'Anki (.txt)'])(
            'are in %s',
            (format) => {
                const text = download(format, withMetadata);
                for (const { url } of credits) expect(text).toContain(url);
            }
        );

        it('are in a file that Anki accepts', () => {
            download('Anki (.txt)', withMetadata);
            expect(downloadFile).toHaveBeenCalledWith(
                expect.stringMatching(/^#separator:tab\n/),
                'French_Studyset.txt',
                'text/plain'
            );
        });

        it('come back from Markdown, with the last card unchanged', () => {
            const result = parseMarkdownCards(download('MD', withMetadata));
            expect(result.credits).toEqual(credits);
            expect(result.cards.map(({ definition }) => definition)).toEqual([
                'hello',
            ]);
        });
    });
});
