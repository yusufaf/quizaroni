// @vitest-environment jsdom
import { StrictMode, type ReactNode } from 'react';
import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from 'vite-plus/test';
import {
    act,
    render,
    screen,
    fireEvent,
    waitFor,
    within,
} from '@testing-library/react';
import { Dialog } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import ImportFlow from './ImportFlow';
import { Card } from 'shared/types';
import { createLightTheme } from 'shared/theme/themes';

const theme = createLightTheme();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// The real package needs React 19 (see ImportCardsModal.test.tsx).
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

const noMedia = () => ({ files: new Map(), skipped: [] });
const parseApkgMock = vi.fn();
vi.mock('utilities/ankiApkg', () => ({
    parseApkg: (...args: unknown[]) => parseApkgMock(...args),
    MAX_APKG_BYTES: 50 * 1024 * 1024,
}));

const makeCard = (term: string, definition: string): Card => ({
    term,
    definition,
    cardUUID: `${term}-uuid`,
    categories: [],
    files: [],
    notes: [],
    important: false,
});

type FlowProps = React.ComponentProps<typeof ImportFlow>;

const renderFlow = (
    props?: Partial<Extract<FlowProps, { mode: 'append' }>>
) => {
    const onImport = vi.fn();
    render(
        <ThemeProvider theme={theme}>
            <ImportFlow mode="append" onImport={onImport} {...props} />
        </ThemeProvider>
    );
    return { onImport };
};

const chooseFormat = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));

const getTextarea = () =>
    screen.getByRole<HTMLTextAreaElement>('textbox', {
        name: 'create.importTextLabel',
    });

const pasteQuizlet = (text: string) => {
    chooseFormat('create.formatQuizlet');
    fireEvent.change(getTextarea(), { target: { value: text } });
};

const openPreview = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
    await screen.findByRole('table');
};

const uploadApkg = async () => {
    chooseFormat('create.formatApkg');
    const input = document.querySelector(
        'input[type="file"]'
    ) as HTMLInputElement;
    fireEvent.change(input, {
        target: { files: [new File(['bytes'], 'deck.apkg')] },
    });
    // Named create.readingFile until the read ends.
    const preview = await screen.findByRole<HTMLButtonElement>('button', {
        name: 'create.preview',
    });
    expect(preview.disabled).toBe(false);
    return preview;
};

const describedBy = (el: HTMLElement) =>
    (el.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '');

beforeEach(() => {
    parseApkgMock.mockReset();
});

describe('ImportFlow keyboard', () => {
    it('leaves Tab and Shift+Tab to the browser', () => {
        renderFlow();
        pasteQuizlet('DNA\tGenetic material');
        const textarea = getTextarea();

        // fireEvent returns false when a handler prevented the default.
        expect(fireEvent.keyDown(textarea, { key: 'Tab' })).toBe(true);
        expect(
            fireEvent.keyDown(textarea, { key: 'Tab', shiftKey: true })
        ).toBe(true);
        expect(textarea.value).toBe('DNA\tGenetic material');
    });

    it('opens the preview with Ctrl+S', async () => {
        renderFlow();
        pasteQuizlet('DNA\tGenetic material');

        expect(
            fireEvent.keyDown(getTextarea(), { key: 's', ctrlKey: true })
        ).toBe(false);
        expect(await screen.findByRole('table')).toBeTruthy();
    });
});

describe('ImportFlow names', () => {
    it('labels the format group', () => {
        renderFlow();
        expect(
            screen.getByRole('group', { name: 'create.importFormat' })
        ).toBeTruthy();
    });

    it.each([
        ['create.formatJson', 'create.uploadJsonFile', 'create.dropJsonFile'],
        [
            'create.formatQuizlet',
            'create.uploadTextFile',
            'create.dropTextFile',
        ],
        ['create.formatAnki', 'create.uploadTextFile', 'create.dropTextFile'],
        [
            'create.formatMarkdown',
            'create.uploadMarkdownFile',
            'create.dropMarkdownFile',
        ],
    ])('names the upload and drop targets for %s', (format, upload, drop) => {
        renderFlow();
        chooseFormat(format);

        expect(screen.getByRole('button', { name: upload })).toBeTruthy();
        fireEvent.dragEnter(getTextarea(), { dataTransfer: { items: [{}] } });
        expect(screen.getByText(drop)).toBeTruthy();
    });

    it('opens the file picker from the .apkg drop area', () => {
        renderFlow();
        chooseFormat('create.formatApkg');
        expect(
            screen.getByRole('button', { name: 'create.uploadApkgFile' })
        ).toBeTruthy();

        const input = document.querySelector(
            'input[type="file"]'
        ) as HTMLInputElement;
        const click = vi.spyOn(input, 'click');
        fireEvent.click(
            screen.getByRole('button', { name: 'create.apkgDropPrompt' })
        );
        expect(click).toHaveBeenCalledTimes(1);
    });

    it('describes the textarea with its hint', () => {
        renderFlow();
        pasteQuizlet('');
        expect(describedBy(getTextarea())).toEqual(['create.quizletHint']);
    });
});

describe('ImportFlow focus and announcements', () => {
    it('focuses the heading of each step when the step changes', async () => {
        renderFlow();
        pasteQuizlet('DNA\tGenetic material');
        await openPreview();
        expect(document.activeElement).toBe(
            screen.getByRole('heading', { name: 'create.importStepPreview' })
        );

        fireEvent.click(
            screen.getByRole('button', { name: 'create.previewBack' })
        );
        expect(document.activeElement).toBe(
            screen.getByRole('heading', { name: 'create.importStepInput' })
        );
    });

    it('leaves focus alone on the first render', () => {
        render(
            <StrictMode>
                <ThemeProvider theme={theme}>
                    <ImportFlow mode="append" onImport={vi.fn()} />
                </ThemeProvider>
            </StrictMode>
        );
        expect(document.activeElement).toBe(document.body);
    });

    it('uses a level 2 heading on a page and level 3 in a dialog', () => {
        render(
            <ThemeProvider theme={theme}>
                <ImportFlow mode="create" renderConfirm={() => null} />
            </ThemeProvider>
        );
        expect(
            screen.getByRole('heading', {
                name: 'create.importStepInput',
                level: 2,
            })
        ).toBeTruthy();

        render(
            <ThemeProvider theme={theme}>
                <Dialog open>
                    <ImportFlow mode="append" onImport={vi.fn()} />
                </Dialog>
            </ThemeProvider>
        );
        expect(
            within(screen.getByRole('dialog')).getByRole('heading', {
                name: 'create.importStepInput',
                level: 3,
            })
        ).toBeTruthy();
    });

    it('announces .apkg parsing and the counts in one status region', async () => {
        let finish: (value: unknown) => void = () => {};
        parseApkgMock.mockReturnValue(
            new Promise((resolve) => {
                finish = resolve;
            })
        );
        renderFlow({ existingCards: [makeCard('DNA', 'old')] });
        const status = screen.getByRole('status');
        expect(status.textContent).toBe('');

        const preview = await uploadApkg();
        preview.focus();
        fireEvent.click(preview);
        expect(status.textContent).toBe('create.parsingApkg');

        // Still focusable, so a failed parse doesn't drop focus.
        expect(preview.textContent).toBe('create.readingFile');
        expect(preview.disabled).toBe(false);
        expect(preview.getAttribute('aria-disabled')).toBe('true');
        expect(document.activeElement).toBe(preview);
        fireEvent.click(preview);
        expect(parseApkgMock).toHaveBeenCalledTimes(1);

        finish({
            cards: [makeCard('DNA', 'new'), makeCard('RNA', 'messenger')],
            media: {
                files: new Map(),
                skipped: [
                    {
                        cardUUID: 'RNA-uuid',
                        label: 'RNA',
                        files: [{ name: 'rna.png', reason: 'notImported' }],
                    },
                ],
            },
        });
        await screen.findByRole('table');
        expect(screen.getByRole('status')).toBe(status);
        const counts =
            'create.previewFoundCards. create.previewDuplicateCount. create.apkgMediaSkipped';
        await waitFor(() => expect(status.textContent).toBe(counts));
        expect(screen.queryByRole('alert')).toBeNull();

        fireEvent.click(screen.getAllByRole('checkbox')[1] as HTMLElement);
        expect(status.textContent).toBe(counts);
    });

    it('clears the status and alerts when an .apkg fails to parse', async () => {
        parseApkgMock.mockResolvedValue({
            cards: [],
            error: 'bad zip',
            errorKey: 'archiveUnreadable',
        });
        renderFlow();
        const preview = await uploadApkg();
        preview.focus();
        fireEvent.click(preview);

        expect((await screen.findByRole('alert')).textContent).toBe(
            'create.apkgArchiveUnreadable'
        );
        await waitFor(() =>
            expect(screen.getByRole('status').textContent).toBe('')
        );
        expect(document.activeElement).toBe(preview);
    });

    it('ties the live JSON error to the textarea instead of alerting', () => {
        renderFlow();
        const textarea = getTextarea();
        expect(textarea.getAttribute('aria-invalid')).toBe('false');

        fireEvent.change(textarea, { target: { value: '{"term":' } });
        expect(textarea.getAttribute('aria-invalid')).toBe('true');
        const [hint, error] = describedBy(textarea);
        expect(hint).toBe('create.pasteOrUploadJson');
        expect(error).toMatch(/JSON/);
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('puts the row error count in the status, not an alert', async () => {
        renderFlow();
        pasteQuizlet('DNA\tGenetic material\nno tab here');
        await openPreview();

        await waitFor(() =>
            expect(screen.getByRole('status').textContent).toBe(
                'create.previewFoundCards. create.previewRowErrors'
            )
        );
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('alerts on a submit error', async () => {
        renderFlow();
        pasteQuizlet('no separator at all');
        fireEvent.click(screen.getByRole('button', { name: 'create.preview' }));
        expect((await screen.findByRole('alert')).textContent).toMatch(
            /No rows contained the chosen separator/
        );
    });
});

describe('ImportFlow preview table', () => {
    it('names each row and describes its duplicate status', async () => {
        renderFlow({ existingCards: [makeCard('DNA', 'old')] });
        pasteQuizlet('DNA\tGenetic material\nRNA\tone\nRNA\tone\ncell\tunit');
        await openPreview();

        const rowCheckboxes = screen.getAllByRole('checkbox', {
            name: 'create.previewSelectCard',
        });
        expect(rowCheckboxes.map(describedBy)).toEqual([
            ['create.previewDuplicatecreate.previewMatchesCard'],
            [],
            ['create.previewDuplicateInBatchcreate.previewMatchesRow'],
            [],
        ]);
    });

    it('keeps the duplicate flag out of the truncated term', async () => {
        renderFlow({ existingCards: [makeCard('DNA', 'old')] });
        pasteQuizlet('DNA\tGenetic material');
        await openPreview();

        const term = screen.getByTitle('DNA');
        expect(getComputedStyle(term).textOverflow).toBe('ellipsis');
        expect(term.textContent).toBe('DNA');
        const cell = term.closest('td') as HTMLElement;
        expect(within(cell).getByText('create.previewDuplicate')).toBeTruthy();
        expect(getComputedStyle(cell).textOverflow).not.toBe('ellipsis');
    });
});

describe('ImportFlow onImport', () => {
    it('hands over the selected cards and their format', async () => {
        const { onImport } = renderFlow();
        pasteQuizlet('DNA\tGenetic material');
        await openPreview();
        fireEvent.click(
            screen.getByRole('button', { name: 'create.previewImportCount' })
        );

        expect(onImport).toHaveBeenCalledTimes(1);
        const [cards, format] = onImport.mock.calls[0] as [Card[], string];
        expect(cards.map((c) => c.term)).toEqual(['DNA']);
        expect(format).toBe('quizlet');
    });
});

describe('ImportFlow Anki reversed cards', () => {
    it('parses the same package again with reversed cards', async () => {
        parseApkgMock.mockResolvedValue({
            cards: [makeCard('Hund', 'dog')],
            media: noMedia(),
            reverseCardCount: 1,
            imageOcclusionSkipped: 0,
        });
        const { onImport } = renderFlow();
        fireEvent.click(await uploadApkg());
        await screen.findByRole('table');

        parseApkgMock.mockResolvedValue({
            cards: [makeCard('Hund', 'dog'), makeCard('dog', 'Hund')],
            media: noMedia(),
            reverseCardCount: 1,
            imageOcclusionSkipped: 0,
        });
        fireEvent.click(
            screen.getByRole('checkbox', { name: 'create.apkgReversedCards' })
        );
        await waitFor(() => expect(parseApkgMock).toHaveBeenCalledTimes(2));
        const [first, second] = parseApkgMock.mock.calls as [
            Uint8Array,
            { reversedCards: boolean },
        ][];
        expect(second![0]).toBe(first![0]);
        expect(second![1]).toMatchObject({ reversedCards: true });

        await waitFor(() =>
            expect(
                screen.getByRole('checkbox', {
                    name: 'create.apkgReversedCards',
                })
            ).toHaveProperty('checked', true)
        );
        fireEvent.click(
            screen.getByRole('button', { name: 'create.previewImportCount' })
        );
        const [cards] = onImport.mock.calls[0] as [Card[]];
        expect(cards.map((card) => card.term)).toEqual(['Hund', 'dog']);
    });
});

const getPreview = () =>
    screen.getByRole<HTMLButtonElement>('button', {
        name: /create\.(preview|readingFile)$/,
    });

const pickFile = (file: File) =>
    fireEvent.change(
        document.querySelector('input[type="file"]') as HTMLInputElement,
        { target: { files: [file] } }
    );

const dropFile = (target: HTMLElement, file: File) =>
    fireEvent.drop(target, {
        dataTransfer: { files: { length: 1, item: () => file } },
    });

describe('ImportFlow file extensions', () => {
    const json = JSON.stringify([{ term: 'DNA', definition: 'acid' }]);

    it.each([
        ['picked', pickFile],
        ['dropped', (file: File) => dropFile(getTextarea(), file)],
    ])('accepts a %s .JSON file', async (_how, choose) => {
        renderFlow();
        choose(new File([json], 'Cards.JSON'));
        await waitFor(() => expect(getTextarea().value).toContain('DNA'));
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each([
        ['picked', pickFile],
        [
            'dropped',
            (file: File) =>
                dropFile(
                    screen.getByRole('button', {
                        name: 'create.apkgDropPrompt',
                    }),
                    file
                ),
        ],
    ])('accepts a %s .APKG file', async (_how, choose) => {
        renderFlow();
        chooseFormat('create.formatApkg');
        choose(new File(['bytes'], 'DECK.APKG'));
        await waitFor(() => {
            expect(getPreview().textContent).toBe('create.preview');
            expect(getPreview().disabled).toBe(false);
        });
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each([
        ['create.formatJson', 'cards.txt', 'create.pleaseUploadJson'],
        ['create.formatApkg', 'deck.zip', 'create.pleaseUploadApkg'],
    ])('rejects another extension for %s', (format, name, message) => {
        renderFlow();
        // Pressing the format that is already chosen changes nothing.
        chooseFormat(format);
        pickFile(new File(['x'], name));
        expect(screen.getByRole('alert').textContent).toBe(message);
        expect(getPreview().disabled).toBe(true);
    });
});

describe('ImportFlow while a file is being read', () => {
    // Stands in for FileReader so each read ends when the test says so.
    class SlowReader {
        static reads: SlowReader[] = [];
        onload: ((e: { target: { result: unknown } }) => void) | null = null;
        onerror: (() => void) | null = null;
        readAsText() {
            SlowReader.reads.push(this);
        }
        readAsArrayBuffer() {
            SlowReader.reads.push(this);
        }
    }

    const finishRead = (index: number, result: unknown) =>
        act(() => SlowReader.reads[index]?.onload?.({ target: { result } }));
    const failRead = (index: number) =>
        act(() => SlowReader.reads[index]?.onerror?.());
    const bytes = (value: number) => new Uint8Array([value]).buffer;

    beforeEach(() => {
        SlowReader.reads = [];
        vi.stubGlobal('FileReader', SlowReader);
        parseApkgMock.mockResolvedValue({
            cards: [makeCard('DNA', 'acid')],
            media: noMedia(),
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('holds Preview and Ctrl+S until a text file is read', async () => {
        renderFlow();
        pasteQuizlet('old\tcard');
        const preview = getPreview();
        preview.focus();
        pickFile(new File([''], 'new.txt'));

        expect(preview.disabled).toBe(false);
        expect(preview.getAttribute('aria-disabled')).toBe('true');
        fireEvent.click(preview);
        expect(screen.queryByRole('table')).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(document.activeElement).toBe(preview);

        // The browser's own save dialog stays suppressed.
        const textarea = getTextarea();
        textarea.focus();
        expect(fireEvent.keyDown(textarea, { key: 's', ctrlKey: true })).toBe(
            false
        );
        expect(screen.queryByRole('table')).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(document.activeElement).toBe(textarea);
        // Anything typed now would be overwritten when the read ends.
        expect(textarea.readOnly).toBe(true);

        finishRead(0, 'new\tcard');
        expect(textarea.readOnly).toBe(false);
        await openPreview();
        expect(screen.getByTitle('new')).toBeTruthy();
        expect(screen.queryByTitle('old')).toBeNull();
    });

    it('never parses the previous .apkg while the next one is read', async () => {
        renderFlow();
        chooseFormat('create.formatApkg');
        pickFile(new File([''], 'first.apkg'));
        finishRead(0, bytes(1));
        pickFile(new File([''], 'second.apkg'));

        const preview = getPreview();
        preview.focus();
        fireEvent.click(preview);
        expect(parseApkgMock).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(preview);

        finishRead(1, bytes(2));
        await openPreview();
        expect(parseApkgMock.mock.calls).toEqual([
            [
                new Uint8Array([2]),
                { reversedCards: false, includeMedia: false },
            ],
        ]);
    });

    it('keeps the newest file when reads finish out of order', () => {
        renderFlow();
        chooseFormat('create.formatQuizlet');
        pickFile(new File([''], 'first.txt'));
        pickFile(new File([''], 'second.txt'));

        finishRead(0, 'first\tcard');
        expect(getTextarea().value).toBe('');
        expect(getPreview().getAttribute('aria-disabled')).toBe('true');
        finishRead(1, 'second\tcard');
        expect(getTextarea().value).toBe('second\tcard');
    });

    it('discards a text read when the format changes', () => {
        renderFlow();
        chooseFormat('create.formatQuizlet');
        pickFile(new File([''], 'cards.txt'));
        chooseFormat('create.formatMarkdown');
        finishRead(0, 'late\tcard');

        expect(getTextarea().value).toBe('');
        expect(getPreview().disabled).toBe(true);
    });

    it('keeps text pasted under another format when an .apkg is chosen', () => {
        renderFlow();
        pasteQuizlet('DNA\tGenetic material');
        chooseFormat('create.formatApkg');
        pickFile(new File([''], 'deck.apkg'));
        chooseFormat('create.formatQuizlet');
        expect(getTextarea().value).toBe('DNA\tGenetic material');
    });

    it.each([
        ['create.formatQuizlet', 'cards.txt', 'late\tcard'],
        ['create.formatApkg', 'deck.apkg', bytes(1)],
    ])('discards a read cleared by the user for %s', (format, name, result) => {
        renderFlow();
        chooseFormat(format);
        pickFile(new File([''], name));
        fireEvent.click(
            screen.getByRole('button', { name: 'create.clearEditor' })
        );
        finishRead(0, result);

        expect(screen.queryByText('create.selectedFile')).toBeNull();
        expect(getPreview().disabled).toBe(true);
    });

    it('discards a .csv read when the format changes', async () => {
        let finish: (value: ArrayBuffer) => void = () => {};
        const file = new File([''], 'cards.csv');
        file.arrayBuffer = () =>
            new Promise((resolve) => {
                finish = resolve;
            });
        renderFlow();
        chooseFormat('create.formatQuizlet');
        pickFile(file);
        expect(getPreview().getAttribute('aria-disabled')).toBe('true');
        chooseFormat('create.formatMarkdown');
        await act(async () =>
            finish(new TextEncoder().encode('late,card').buffer as ArrayBuffer)
        );

        expect(getTextarea().value).toBe('');
    });

    it.each([
        ['create.formatQuizlet', 'cards.txt', 'new\tcard'],
        ['create.formatApkg', 'deck.apkg', bytes(1)],
    ])('recovers from a failed read for %s', async (format, name, result) => {
        renderFlow();
        chooseFormat(format);
        pickFile(new File([''], name));
        failRead(0);
        expect(screen.getByRole('alert').textContent).toBe(
            'create.failedToReadFile'
        );
        expect(getPreview().textContent).toBe('create.preview');

        pickFile(new File([''], name));
        expect(screen.queryByRole('alert')).toBeNull();
        finishRead(1, result);
        await openPreview();
    });

    it('keeps the text already in the box when a read fails', async () => {
        renderFlow();
        pasteQuizlet('DNA\tGenetic material');
        pickFile(new File([''], 'cards.txt'));
        fireEvent.keyDown(getTextarea(), { key: 's', ctrlKey: true });
        expect(screen.queryByRole('table')).toBeNull();
        failRead(0);

        expect(getTextarea().value).toBe('DNA\tGenetic material');
        await openPreview();
        expect(screen.getByTitle('DNA')).toBeTruthy();
    });

    it('keeps the text already in the box when the format changes', () => {
        renderFlow();
        pasteQuizlet('DNA\tGenetic material');
        pickFile(new File([''], 'cards.txt'));
        chooseFormat('create.formatAnki');
        finishRead(0, 'late\tcard');
        expect(getTextarea().value).toBe('DNA\tGenetic material');
    });

    it('clears a JSON error once a valid file has loaded', () => {
        renderFlow();
        fireEvent.change(getTextarea(), { target: { value: '{"term":' } });
        pickFile(new File([''], 'cards.json'));
        finishRead(0, '[]');
        expect(getTextarea().getAttribute('aria-invalid')).toBe('false');
    });

    it('ignores the failure of a read that was replaced', () => {
        renderFlow();
        chooseFormat('create.formatQuizlet');
        pickFile(new File([''], 'first.txt'));
        pickFile(new File([''], 'second.txt'));
        failRead(0);
        expect(screen.queryByRole('alert')).toBeNull();
        finishRead(1, 'second\tcard');
        expect(getTextarea().value).toBe('second\tcard');
    });
});
