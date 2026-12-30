// @vitest-environment jsdom
import type { ReactNode } from 'react';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { bookCredits } from '../../../testing/textbookCredits';
import ImportFlow, { type ImportPreview } from './ImportFlow';
import type { Card } from 'shared/types';
import { createLightTheme } from 'shared/theme/themes';
import { newProgress } from 'shared/utilities/srs';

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
    MAX_APKG_BYTES: 1024,
}));

const ankiCard: Card = {
    term: 'Hund',
    definition: 'dog',
    cardUUID: 'c',
    categories: ['Tiere'],
    files: [],
    notes: [],
    important: false,
};

let preview: ImportPreview | null = null;

const renderFlow = () =>
    render(
        <ThemeProvider theme={theme}>
            <ImportFlow
                mode="create"
                renderConfirm={(next) => {
                    preview = next;
                    return <button onClick={next.onBack}>back</button>;
                }}
                inputFooter={<p>footer</p>}
            />
        </ThemeProvider>
    );

const dropZone = () =>
    screen.getByRole('button', { name: /import\.dropPrompt/ });
const textbox = () =>
    screen.getByRole<HTMLTextAreaElement>('textbox', {
        name: 'create.importTextLabel',
    });
const previewButton = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'create.preview' });
const choose = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));
const chosenFormat = () =>
    screen
        .getAllByRole('button', { pressed: true })
        .map((button) => button.textContent);

const transfer = (...files: File[]) => ({
    dataTransfer: {
        files: { length: files.length, item: (i: number) => files[i] ?? null },
    },
});
const drop = (...files: File[]) =>
    fireEvent.drop(dropZone(), transfer(...files));
const file = (name: string, content: string) => new File([content], name);

const paste = (text: string) => {
    const box = textbox();
    box.setSelectionRange(0, box.value.length);
    fireEvent.paste(box);
    fireEvent.change(box, { target: { value: text } });
};

const previewed = async () => {
    await screen.findByRole('table');
    return {
        terms: preview!.cards.map((card) => card.term),
        format: preview!.format,
        title: preview!.suggestedTitle,
    };
};
const goBack = () => choose('back');
const alertText = async () => (await screen.findByRole('alert')).textContent;
const leavingIsBlocked = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
};

beforeEach(() => {
    preview = null;
    parseApkgMock.mockReset();
    parseApkgMock.mockResolvedValue({
        cards: [ankiCard],
        decks: [{ id: 1, name: 'Default', cards: [ankiCard] }],
        media: noMedia(),
    });
});
afterEach(cleanup);

describe('ImportFlow create mode files', () => {
    it('hands on the textbook credits of a downloaded set', async () => {
        const credits = bookCredits(1);
        renderFlow();
        drop(
            file(
                'set.json',
                JSON.stringify({
                    cards: [{ term: 'a', definition: 'b' }],
                    credits,
                })
            )
        );
        await previewed();
        expect(preview!.credits).toEqual(credits);
    });

    const json = JSON.stringify({
        cards: { 'Card 1': { term: 'DNA', definition: 'acid' } },
        metadata: { title: 'Biology' },
    });

    it.each([
        ['cells.txt', 'DNA\tacid', 'quizlet', 'cells'],
        ['cells.csv', 'Term,Definition\nDNA,acid', 'quizlet', 'cells'],
        ['cells.md', '# Cells\n\nDNA:: acid', 'markdown', 'Cells'],
        ['cells.json', json, 'json', 'Biology'],
    ])(
        'takes %s straight to its preview',
        async (name, text, format, title) => {
            renderFlow();
            drop(file(name, text));
            expect(await previewed()).toEqual({
                terms: ['DNA'],
                format,
                title,
            });
            expect(screen.queryByText('footer')).toBeNull();
        }
    );

    it('takes an .apkg from the file picker straight to its preview', async () => {
        renderFlow();
        const input =
            document.querySelector<HTMLInputElement>('input[type="file"]')!;
        const click = vi.spyOn(input, 'click');
        fireEvent.click(dropZone());
        expect(click).toHaveBeenCalledOnce();

        fireEvent.change(input, {
            target: { files: [file('German.apkg', 'zip')] },
        });
        expect(await previewed()).toEqual({
            terms: ['Hund'],
            format: 'apkg',
            title: 'German',
        });
    });

    it('also takes a file dropped on the text box', async () => {
        renderFlow();
        fireEvent.drop(textbox(), transfer(file('cells.txt', 'DNA\tacid')));
        expect((await previewed()).title).toBe('cells');
    });

    it('keeps the text and the guessed format when a file has no cards', async () => {
        renderFlow();
        drop(file('cells.txt', 'DNA - acid'));
        expect(await alertText()).toMatch(/No rows contained/);
        expect(textbox().value).toBe('DNA - acid');
        expect(chosenFormat()).toEqual(['create.formatQuizlet']);
    });

    it.each([
        [
            'another kind of file',
            [file('a.pdf', '%PDF-1.7')],
            'unsupportedFile',
        ],
        [
            'a file that is too large',
            [file('a.txt', 'x'.repeat(1025))],
            'fileTooLarge',
        ],
        [
            'two files',
            [file('a.txt', 'a\tb'), file('b.txt', 'a\tb')],
            'oneFileOnly',
        ],
    ])('refuses %s', async (_name, files, message) => {
        renderFlow();
        paste('mine\tkept');
        drop(...files);
        expect(await alertText()).toBe(`import.${message}`);
        expect(textbox().value).toBe('mine\tkept');
    });

    it('leaves the box alone when an .apkg fails, and keeps focus', async () => {
        parseApkgMock.mockResolvedValue({
            cards: [],
            error: 'bad',
            errorKey: 'archiveUnreadable',
        });
        renderFlow();
        paste('mine\tkept');
        dropZone().focus();
        drop(file('deck.apkg', 'zip'));
        expect(await alertText()).toBe('create.apkgArchiveUnreadable');
        expect(textbox().value).toBe('mine\tkept');
        expect(chosenFormat()).toEqual(['create.formatQuizlet']);
        expect(document.activeElement).toBe(dropZone());
    });

    it('never parses an earlier .apkg again', async () => {
        renderFlow();
        choose('create.formatQuizlet');
        drop(file('German.apkg', 'zip'));
        await previewed();
        goBack();
        expect(previewButton().disabled).toBe(true);
        paste('DNA\tacid');
        fireEvent.click(previewButton());
        expect(await previewed()).toEqual({
            terms: ['DNA'],
            format: 'quizlet',
            title: null,
        });
    });

    it('drops a read that a newer file replaced, and guards the page meanwhile', async () => {
        const finish: ((value: ArrayBuffer) => void)[] = [];
        const slow = (name: string) => {
            const slowFile = file(name, 'x');
            slowFile.arrayBuffer = () =>
                new Promise((resolve) => finish.push(resolve));
            return slowFile;
        };
        const bytes = (text: string) =>
            new TextEncoder().encode(text).buffer as ArrayBuffer;
        renderFlow();
        expect(leavingIsBlocked()).toBe(false);
        drop(slow('first.txt'));
        drop(slow('second.txt'));
        expect(leavingIsBlocked()).toBe(true);

        await act(async () => finish[0]!(bytes('first\tcard')));
        expect(screen.queryByRole('table')).toBeNull();
        await act(async () => finish[1]!(bytes('second\tcard')));
        expect(await previewed()).toMatchObject({
            terms: ['second'],
            title: 'second',
        });
        expect(leavingIsBlocked()).toBe(false);
    });

    it('removes images in a JSON file and counts them as skipped', async () => {
        renderFlow();
        drop(
            file(
                'a.json',
                JSON.stringify([
                    { term: 'a', definition: 'b', files: [{ key: 'x/y' }] },
                    { term: 'c', definition: 'd' },
                ])
            )
        );
        await previewed();
        expect(preview!.cards.map((card) => card.files)).toEqual([[], []]);
        expect(screen.getAllByText('create.apkgMediaSkipped')).not.toEqual([]);
    });

    it('shows no overlay on the text box while dragging over the drop zone', () => {
        renderFlow();
        const items = { dataTransfer: { items: [{}] } };
        fireEvent.dragEnter(dropZone(), items);
        expect(screen.queryByText('import.dropOverlay')).toBeNull();
        fireEvent.dragEnter(textbox(), items);
        expect(screen.getByText('import.dropOverlay')).toBeTruthy();
    });
});

describe('ImportFlow create mode text', () => {
    it('offers the text formats only, starting on Quizlet', () => {
        renderFlow();
        expect(chosenFormat()).toEqual(['create.formatQuizlet']);
        expect(
            screen.queryByRole('button', { name: 'create.formatApkg' })
        ).toBeNull();
        expect(screen.getByText('footer')).toBeTruthy();
    });

    it('picks the format of pasted text, unless the user chose one', () => {
        renderFlow();
        paste('DNA:: acid');
        expect(chosenFormat()).toEqual(['create.formatMarkdown']);

        choose('create.formatAnki');
        paste('[{"term":"a","definition":"b"}]');
        expect(chosenFormat()).toEqual(['create.formatAnki']);

        choose('create.clearEditor');
        paste('[{"term":"a","definition":"b"}]');
        expect(chosenFormat()).toEqual(['create.formatJson']);
    });

    it('sets the separator of a pasted CSV too', async () => {
        renderFlow();
        paste('Term,Definition\nDNA,acid');
        fireEvent.click(previewButton());
        expect((await previewed()).terms).toEqual(['DNA']);
    });

    it('forgets the file name once the text is replaced, not when it is edited', async () => {
        renderFlow();
        drop(file('biology.csv', 'DNA,acid'));
        await previewed();

        goBack();
        fireEvent.change(textbox(), { target: { value: 'DNA,acid!' } });
        fireEvent.click(previewButton());
        expect((await previewed()).title).toBe('biology');

        goBack();
        paste('Hund\tdog');
        fireEvent.click(previewButton());
        expect((await previewed()).title).toBeNull();
    });

    it('keeps the file name when its format is corrected', async () => {
        renderFlow();
        drop(file('biology.txt', 'DNA\tacid'));
        await previewed();
        goBack();
        choose('create.formatAnki');
        fireEvent.click(previewButton());
        expect(await previewed()).toMatchObject({
            format: 'anki',
            title: 'biology',
        });
    });

    it('drops the JSON error when the text becomes another format', async () => {
        renderFlow();
        drop(file('a.json', '[{"term":"a","definition":"b"}]'));
        await previewed();
        goBack();
        paste('DNA\tacid');
        expect(previewButton().disabled).toBe(false);
        fireEvent.click(previewButton());
        expect((await previewed()).terms).toEqual(['DNA']);

        goBack();
        choose('create.formatJson');
        fireEvent.change(textbox(), { target: { value: '{"term":' } });
        expect(previewButton().disabled).toBe(true);
        drop(file('b.txt', 'RNA\tacid'));
        await previewed();
        goBack();
        await waitFor(() => expect(previewButton().disabled).toBe(false));
    });

    it('hands over only the ticked cards', async () => {
        renderFlow();
        paste('a\tb\nc\td');
        fireEvent.click(previewButton());
        await previewed();
        fireEvent.click(screen.getAllByRole('checkbox')[1]!);
        expect(preview!.cards.map((card) => card.term)).toEqual(['c']);
    });
});

describe('ImportFlow create mode Anki decks', () => {
    const anki = (term: string, definition = `${term} def`): Card => ({
        ...ankiCard,
        term,
        definition,
        cardUUID: term,
        categories: [],
    });
    const hablar = anki('hablar');
    const comer = anki('comer');
    const perro = anki('perro');

    const mockDecks = (...decks: [string, Card[]][]) =>
        parseApkgMock.mockResolvedValue({
            cards: decks.flatMap(([, cards]) => cards),
            decks: decks.map(([name, cards], index) => ({
                id: index + 10,
                name,
                cards,
            })),
            media: noMedia(),
        });

    const openDecks = async () => {
        renderFlow();
        drop(file('collection.colpkg', 'zip'));
        await screen.findByRole('table');
    };
    const deckBox = (name: string) =>
        screen.getByRole('checkbox', { name: `${name} (create.cardCount)` });
    const groups = () =>
        preview!.decks?.map((deck) => [deck.title, terms(deck.cards)]);
    const terms = (cards: Card[]) => cards.map((card) => card.term);
    const rowTerms = () =>
        screen
            .getAllByRole('checkbox', { name: 'create.previewSelectCard' })
            .map((box) => box.closest('tr')!.textContent);
    const showDeck = (name: string) => {
        fireEvent.mouseDown(
            screen.getByRole('combobox', { name: 'import.deckToPreview' })
        );
        fireEvent.click(screen.getByRole('option', { name }));
    };

    beforeEach(() => {
        mockDecks(
            ['Spanish › Verbs', [hablar, comer]],
            ['Spanish › Nouns', [perro]]
        );
    });

    it('lists the decks and hands over one set per deck', async () => {
        await openDecks();
        expect(
            screen.getByRole('heading', { name: 'import.decksHeading' })
        ).toBeTruthy();
        expect(deckBox('Spanish › Verbs')).toHaveProperty('checked', true);
        expect(deckBox('Spanish › Nouns')).toHaveProperty('checked', true);
        expect(
            screen.getByRole('checkbox', { name: 'import.mergeDecks' })
        ).toHaveProperty('checked', false);
        expect(groups()).toEqual([
            ['Spanish › Verbs', ['hablar', 'comer']],
            ['Spanish › Nouns', ['perro']],
        ]);
        expect(terms(preview!.cards)).toEqual(['hablar', 'comer', 'perro']);
    });

    it('shows one deck at a time', async () => {
        await openDecks();
        expect(rowTerms().join()).toContain('hablar');
        expect(rowTerms().join()).not.toContain('perro');
        showDeck('Spanish › Nouns');
        expect(rowTerms().join()).toContain('perro');
        expect(rowTerms().join()).not.toContain('hablar');
    });

    it('leaves out an unticked deck and an unticked card', async () => {
        await openDecks();
        fireEvent.click(deckBox('Spanish › Nouns'));
        expect(groups()).toEqual([['Spanish › Verbs', ['hablar', 'comer']]]);

        fireEvent.click(
            screen.getAllByRole('checkbox', {
                name: 'create.previewSelectCard',
            })[0]!
        );
        expect(groups()).toEqual([['Spanish › Verbs', ['comer']]]);
        expect(terms(preview!.cards)).toEqual(['comer']);
    });

    it('unticks a whole deck from the table without touching the others', async () => {
        await openDecks();
        showDeck('Spanish › Nouns');
        fireEvent.click(
            screen.getByRole('checkbox', { name: 'create.previewSelectAll' })
        );
        expect(groups()).toEqual([['Spanish › Verbs', ['hablar', 'comer']]]);
    });

    it('hands over nothing once every deck is unticked', async () => {
        await openDecks();
        fireEvent.click(deckBox('Spanish › Verbs'));
        fireEvent.click(deckBox('Spanish › Nouns'));
        expect(preview!.cards).toEqual([]);
        expect(preview!.decks).toEqual([]);
    });

    it('merges the decks into one set, once per repeated card', async () => {
        const again = anki('hablar');
        mockDecks(
            ['Spanish › Verbs', [hablar, comer]],
            ['Spanish › Review', [again, perro]]
        );
        await openDecks();
        fireEvent.click(
            screen.getByRole('checkbox', { name: 'import.mergeDecks' })
        );
        expect(preview!.decks).toBeUndefined();
        expect(terms(preview!.cards)).toEqual(['hablar', 'comer', 'perro']);
    });

    it('counts duplicates only in the decks being imported', async () => {
        mockDecks(
            ['Spanish › Verbs', [hablar, anki('hablar')]],
            ['Spanish › Nouns', [perro]]
        );
        await openDecks();
        expect(
            screen.queryAllByText(/create\.previewDuplicateCount/)
        ).not.toEqual([]);
        fireEvent.click(deckBox('Spanish › Verbs'));
        expect(screen.queryAllByText(/create\.previewDuplicateCount/)).toEqual(
            []
        );
    });

    it('shows no deck list for a package with one deck', async () => {
        mockDecks(['Spanish', [hablar, perro]]);
        await openDecks();
        expect(screen.queryByText('import.decksHeading')).toBeNull();
        expect(preview!.decks).toBeUndefined();
        expect(terms(preview!.cards)).toEqual(['hablar', 'perro']);
    });
});

describe('ImportFlow create mode account download', () => {
    const raw = (term: string, files: unknown[] = []) => ({
        term,
        definition: 'd',
        files,
    });
    const biology = {
        title: 'Biology',
        labels: ['School'],
        categories: ['Cells'],
        cards: [raw('DNA', [{}, {}]), raw('DNA')],
    };
    const french = { title: 'French', cards: [raw('chat')] };
    const download = (studysets?: unknown[]) =>
        JSON.stringify({ format: 'quizaroni-user-data', studysets });
    const dropDownload = (...sets: unknown[]) => {
        renderFlow();
        drop(file('data.json', download(sets)));
        return screen.findByRole('table');
    };
    const setBox = (name: string) =>
        screen.getByRole<HTMLInputElement>('checkbox', {
            name: `${name} (create.cardCount)`,
        });
    const allBox = () =>
        screen.getByRole<HTMLInputElement>('checkbox', {
            name: 'import.selectAllSets',
        });
    const groups = () =>
        preview!.decks?.map((set) => [
            set.title,
            set.source,
            set.cards.map((card) => card.term),
        ]);

    it('lists the sets of a dropped file and hands over what they keep', async () => {
        await dropDownload(biology, french);
        expect(
            screen.getByRole('heading', { name: 'import.setsHeading' })
        ).toBeTruthy();
        expect(
            screen.getByRole('combobox', { name: 'import.setToPreview' })
        ).toBeTruthy();
        expect(
            screen.queryByRole('checkbox', { name: 'import.mergeDecks' })
        ).toBeNull();
        // Both copies of DNA: a restore keeps the set as it was.
        expect(groups()).toEqual([
            ['Biology', 0, ['DNA', 'DNA']],
            ['French', 1, ['chat']],
        ]);
        expect(preview!.decks![0]).toMatchObject({
            categories: ['Cells'],
            details: { labels: ['School'] },
        });
        expect(preview).toMatchObject({ format: 'json', suggestedTitle: null });

        goBack();
        expect(textbox().value).toBe('');
        expect(chosenFormat()).toEqual(['create.formatQuizlet']);
    });

    it('takes a pasted download, whatever format was chosen', async () => {
        renderFlow();
        choose('create.formatMarkdown');
        paste(download([french]));
        fireEvent.click(previewButton());
        await screen.findByRole('table');
        // A single set still gets the list, since it keeps its own title.
        expect(setBox('French').checked).toBe(true);
        expect(groups()).toEqual([['French', 0, ['chat']]]);
        expect(preview!.format).toBe('json');
    });

    it('names a set without a title, and keeps a very long one', async () => {
        const long = 'x'.repeat(300);
        await dropDownload(
            { ...french, title: ' ' },
            { ...french, title: long }
        );
        expect(preview!.decks!.map((set) => set.title)).toEqual([
            'import.defaultTitle',
            long,
        ]);
    });

    it('ticks and unticks every set at once', async () => {
        await dropDownload(biology, french);
        expect(allBox().checked).toBe(true);

        fireEvent.click(setBox('Biology'));
        expect(allBox().checked).toBe(false);
        expect(allBox().dataset.indeterminate).toBe('true');
        // Its place in the download, not among the ticked sets.
        expect(groups()).toEqual([['French', 1, ['chat']]]);

        fireEvent.click(allBox());
        expect(groups()).toHaveLength(2);
        fireEvent.click(allBox());
        expect(groups()).toEqual([]);
    });

    it('mentions left-out files only for the ticked sets', async () => {
        await dropDownload(biology, french, { title: 'Empty', cards: [] });
        expect(screen.getAllByText('import.emptySetsLeftOut')).toHaveLength(1);
        expect(screen.getAllByText('import.filesLeftOut')).toHaveLength(1);
        expect(screen.queryByText('create.apkgMediaSkipped')).toBeNull();
        await waitFor(() =>
            expect(screen.getByRole('status').textContent).toContain(
                'import.filesLeftOut. import.emptySetsLeftOut'
            )
        );

        fireEvent.click(setBox('Biology'));
        expect(screen.queryByText('import.filesLeftOut')).toBeNull();
    });

    it('mentions no files once the card that had them is unticked', async () => {
        await dropDownload(french, biology);
        fireEvent.mouseDown(
            screen.getByRole('combobox', { name: 'import.setToPreview' })
        );
        fireEvent.click(screen.getByRole('option', { name: 'Biology' }));
        const [withFiles, without] = screen.getAllByRole('checkbox', {
            name: 'create.previewSelectCard',
        });
        fireEvent.click(without!);
        expect(screen.getAllByText('import.filesLeftOut')).toHaveLength(1);
        fireEvent.click(withFiles!);
        expect(screen.queryByText('import.filesLeftOut')).toBeNull();
    });

    it.each([
        ['without sets', undefined, 'import.downloadNoSets'],
        ['with no set that has cards', [], 'import.downloadEmpty'],
    ])('explains a download %s', async (_name, sets, message) => {
        renderFlow();
        drop(file('data.json', download(sets)));
        expect(await alertText()).toBe(message);
        expect(textbox().value).toBe('');
    });
});

describe('ImportFlow create mode Anki options', () => {
    const anki = (term: string): Card => ({
        ...ankiCard,
        term,
        definition: `${term} def`,
        cardUUID: term,
        categories: [],
    });
    const result = (
        decks: [string, Card[]][],
        extra: { reverseCardCount?: number; imageOcclusionSkipped?: number }
    ) => ({
        cards: decks.flatMap(([, cards]) => cards),
        decks: decks.map(([name, cards], index) => ({
            id: index + 10,
            name,
            cards,
        })),
        error: null,
        errorKey: null,
        media: noMedia(),
        cardRefs: new Map(),
        progress: new Map(),
        reverseCardCount: 0,
        imageOcclusionSkipped: 0,
        ...extra,
    });
    const deferred = () => {
        let resolve: (value: unknown) => void = () => {};
        const promise = new Promise((done) => {
            resolve = done;
        });
        return { promise, resolve };
    };
    const reversedBox = () =>
        screen.queryByRole<HTMLInputElement>('checkbox', {
            name: 'create.apkgReversedCards',
        });
    const open = async () => {
        renderFlow();
        drop(file('German.apkg', 'zip'));
        await screen.findByRole('table');
    };
    const rowTerms = () =>
        screen
            .getAllByRole('checkbox', { name: 'create.previewSelectCard' })
            .map((box) => box.closest('tr')!.textContent);

    it('hands on the review schedule of a package, but not to the next file', async () => {
        const progress = new Map([['Hund', newProgress('Hund')]]);
        parseApkgMock.mockResolvedValue({
            ...result([['German', [anki('Hund')]]], {}),
            progress,
        });
        await open();
        expect(preview!.progress).toBe(progress);
        goBack();

        drop(file('words.txt', 'mitosis\tcell division\n'));
        await screen.findByRole('table');
        expect(preview!.progress).toBeUndefined();
    });

    it('offers reversed cards only when the package has them', async () => {
        parseApkgMock.mockResolvedValue(
            result([['German', [anki('Hund')]]], { reverseCardCount: 2 })
        );
        await open();
        expect(reversedBox()).toHaveProperty('checked', false);
        goBack();

        parseApkgMock.mockResolvedValue(
            result([['German', [anki('Hund')]]], {})
        );
        drop(file('German.apkg', 'zip'));
        await screen.findByRole('table');
        expect(reversedBox()).toBeNull();
    });

    it('parses the package again with reversed cards, keeping focus', async () => {
        parseApkgMock.mockResolvedValue(
            result([['German', [anki('Hund')]]], { reverseCardCount: 1 })
        );
        await open();
        const next = deferred();
        parseApkgMock.mockReturnValueOnce(next.promise);

        const box = reversedBox()!;
        box.focus();
        fireEvent.click(box);
        expect(parseApkgMock).toHaveBeenLastCalledWith(expect.any(Uint8Array), {
            reversedCards: true,
            includeMedia: true,
        });
        expect(box.getAttribute('aria-disabled')).toBe('true');
        expect(document.activeElement).toBe(box);

        await act(async () => {
            next.resolve(
                result([['German', [anki('Hund'), anki('dog')]]], {
                    reverseCardCount: 1,
                })
            );
        });
        expect(preview!.cards.map((card) => card.term)).toEqual([
            'Hund',
            'dog',
        ]);
        expect(reversedBox()).toHaveProperty('checked', true);
        expect(reversedBox()!.getAttribute('aria-disabled')).toBeNull();
    });

    it('keeps the deck choices when reversed cards are added', async () => {
        parseApkgMock.mockResolvedValue(
            result(
                [
                    ['Spanish › Verbs', [anki('hablar')]],
                    ['Spanish › Nouns', [anki('perro')]],
                ],
                { reverseCardCount: 2 }
            )
        );
        renderFlow();
        drop(file('collection.colpkg', 'zip'));
        await screen.findByRole('table');
        fireEvent.click(
            screen.getByRole('checkbox', {
                name: 'Spanish › Nouns (create.cardCount)',
            })
        );
        fireEvent.mouseDown(
            screen.getByRole('combobox', { name: 'import.deckToPreview' })
        );
        fireEvent.click(
            screen.getByRole('option', { name: 'Spanish › Nouns' })
        );

        parseApkgMock.mockResolvedValue(
            result(
                [
                    ['Spanish › Verbs', [anki('hablar'), anki('to speak')]],
                    ['Spanish › Nouns', [anki('perro'), anki('dog')]],
                ],
                { reverseCardCount: 2 }
            )
        );
        fireEvent.click(reversedBox()!);
        await waitFor(() =>
            expect(reversedBox()).toHaveProperty('checked', true)
        );

        expect(
            screen.getByRole('checkbox', {
                name: 'Spanish › Nouns (create.cardCount)',
            })
        ).toHaveProperty('checked', false);
        expect(rowTerms().join()).toContain('dog');
        expect(preview!.decks?.map((deck) => deck.title)).toEqual([
            'Spanish › Verbs',
        ]);
    });

    it('drops a re-parse that finishes after Back', async () => {
        parseApkgMock.mockResolvedValue(
            result([['German', [anki('Hund')]]], { reverseCardCount: 1 })
        );
        await open();
        const next = deferred();
        parseApkgMock.mockReturnValueOnce(next.promise);
        fireEvent.click(reversedBox()!);
        preview = null;
        goBack();

        await act(async () => {
            next.resolve(
                result([['German', [anki('Hund'), anki('dog')]]], {
                    reverseCardCount: 1,
                })
            );
        });
        expect(screen.queryByRole('table')).toBeNull();
        expect(preview).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(dropZone()).toBeTruthy();
    });

    it('says how many Image Occlusion notes were skipped', async () => {
        parseApkgMock.mockResolvedValue(
            result([['German', [anki('Hund')]]], { imageOcclusionSkipped: 3 })
        );
        await open();
        expect(
            screen.getAllByText('create.apkgImageOcclusionSkipped')
        ).not.toEqual([]);
        await waitFor(() =>
            expect(screen.getByRole('status').textContent).toContain(
                'create.apkgImageOcclusionSkipped'
            )
        );
    });

    it('names the skipped Image Occlusion notes when nothing else is left', async () => {
        parseApkgMock.mockResolvedValue({
            ...result([], { imageOcclusionSkipped: 2 }),
            error: 'No valid cards found in this Anki package.',
            errorKey: 'noCards',
        });
        renderFlow();
        drop(file('German.apkg', 'zip'));
        expect(await alertText()).toBe('create.apkgNoCardsImageOcclusion');
    });
});
