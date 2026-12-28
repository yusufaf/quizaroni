// @vitest-environment jsdom
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { ImportPreview } from 'components/ImportFlow/ImportFlow';
import en from 'i18n/locales/en/common.json';
import type { Card } from 'shared/types';
import type { PlannedSet } from 'shared/utilities/importSets';
import { cardMedia } from '../../testing/ankiPackage';
import { bookCredits } from '../../testing/textbookCredits';
import NewSetsPanel from './NewSetsPanel';

const library = vi.hoisted(() => ({
    current: {} as Record<string, unknown>,
}));
vi.mock('state/api/studysetsAPI', () => ({
    useGetAllStudysets: () => library.current,
}));

const setLibrary = (titles: string[], rest: Record<string, unknown> = {}) => {
    library.current = {
        data: { studysets: titles.map((title) => ({ title })) },
        isFetching: false,
        isError: false,
        isPaused: false,
        ...rest,
    };
};

const card = (term: string, rest: Partial<Card> = {}): Card => ({
    term,
    definition: 'd',
    cardUUID: 'card',
    categories: [],
    files: [],
    notes: [],
    important: false,
    ...rest,
});
// About 1,000 bytes each, so 600 need two sets.
const bigDeck = () =>
    Array.from({ length: 600 }, (_, i) => card(`${i}`.padEnd(880, 'x')));

const setup = (preview: Partial<ImportPreview> = {}) => {
    const onCreate = vi.fn<(sets: PlannedSet[]) => void>();
    const onBack = vi.fn();
    const element = (more: Partial<ImportPreview> = {}) => (
        <NewSetsPanel
            preview={{
                cards: [card('a'), card('b')],
                format: 'quizlet',
                suggestedTitle: 'Biology',
                onBack,
                ...preview,
                ...more,
            }}
            onCreate={onCreate}
        />
    );
    const { rerender } = render(element());
    return {
        onCreate,
        onBack,
        update: (more?: Partial<ImportPreview>) => rerender(element(more)),
    };
};

const button = (name: string) =>
    screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const titleField = () =>
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Set title' });
const rename = (value: string) =>
    fireEvent.change(titleField(), { target: { value } });
const createdTitles = (onCreate: ReturnType<typeof setup>['onCreate']) =>
    onCreate.mock.calls[0]?.[0].map((set) => set.title);

beforeAll(async () => {
    await i18next.use(initReactI18next).init({
        lng: 'en',
        resources: { en: { common: en } },
        defaultNS: 'common',
        interpolation: { escapeValue: false },
    });
});
beforeEach(() => setLibrary([]));
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('NewSetsPanel', () => {
    it('gives every part of a split set the textbook credits', () => {
        const credits = bookCredits(1);
        const { onCreate } = setup({ cards: bigDeck(), credits });
        click('Create 2 sets');
        expect(
            onCreate.mock.calls[0]?.[0].map((set) => set.details?.credits)
        ).toEqual([credits, credits]);
    });

    it('hands on the images and audio of the cards', () => {
        const files = new Map([['a', cardMedia('term', 'a.png')]]);
        const { onCreate } = setup({
            cards: [card('a', { cardUUID: 'a' })],
            media: { files, skipped: [] },
        });
        click('Create set');
        expect(onCreate.mock.calls[0]?.[0][0]?.media).toMatchObject([
            { cardUUID: 'a', side: 'term', file: { name: 'a.png' } },
        ]);
    });

    it('creates one set with the suggested title and the ticked cards', () => {
        const ticked = [card('a', { categories: ['Cells'] })];
        const { onCreate } = setup({ cards: ticked });
        expect(titleField().value).toBe('Biology');
        expect(screen.queryByText('New sets')).toBeNull();

        click('Create set');
        expect(onCreate).toHaveBeenCalledWith([
            { title: 'Biology', cards: ticked, categories: ['Cells'] },
        ]);
    });

    it('falls back to a default title, and needs one', () => {
        const { onCreate } = setup({ suggestedTitle: null });
        expect(titleField().value).toBe('Imported set');

        rename('   ');
        expect(screen.getByText('Enter a title')).toBeTruthy();
        expect(button('Create set').disabled).toBe(true);

        rename(' Cells ');
        click('Create set');
        expect(createdTitles(onCreate)).toEqual(['Cells']);
    });

    it('shows the numbered parts of a deck that is too big', () => {
        const { onCreate } = setup({ cards: bigDeck() });
        expect(
            screen.getByText(
                'This is too big for one set, so it will be split into 2 sets.'
            )
        ).toBeTruthy();
        expect(screen.getByText('Biology (1 of 2)')).toBeTruthy();
        expect(screen.getAllByText('300 Cards')).toHaveLength(2);

        click('Create 2 sets');
        expect(createdTitles(onCreate)).toEqual([
            'Biology (1 of 2)',
            'Biology (2 of 2)',
        ]);
    });

    it('warns about a card no set can hold', () => {
        const { onCreate } = setup({
            cards: [card('a'), card('x'.repeat(420_000))],
        });
        expect(
            screen.getByText('1 card is too large to save and will be skipped.')
        ).toBeTruthy();
        click('Create set');
        expect(onCreate.mock.calls[0]![0][0]!.cards).toHaveLength(1);
    });

    it('creates nothing when no card is ticked', () => {
        setup({ cards: [] });
        expect(button('Nothing to create').disabled).toBe(true);
    });

    it('goes back', () => {
        const { onBack } = setup();
        click('Back');
        expect(onBack).toHaveBeenCalledOnce();
    });
});

describe('NewSetsPanel with a title that is taken', () => {
    it('imports as a copy unless told otherwise', () => {
        setLibrary([' biology']);
        const { onCreate } = setup();
        expect(
            screen.getByRole('group', { name: 'What to do with Biology' })
        ).toBeTruthy();
        expect(button('Import as copy').getAttribute('aria-pressed')).toBe(
            'true'
        );
        expect(screen.getByText('Will be named Biology Copy')).toBeTruthy();

        click('Create set');
        expect(createdTitles(onCreate)).toEqual(['Biology Copy']);
    });

    it('finds a free name when the copy is taken too', () => {
        setLibrary(['Biology', 'Biology Copy']);
        const { onCreate } = setup();
        click('Create set');
        expect(createdTitles(onCreate)).toEqual(['Biology Copy 2']);
    });

    it('checks every part, and skips only the chosen one', () => {
        setLibrary(['Biology (1 of 2)']);
        const { onCreate } = setup({ cards: bigDeck() });
        expect(screen.getAllByRole('button', { name: 'Skip' })).toHaveLength(1);
        click('Skip');
        click('Create set');
        expect(createdTitles(onCreate)).toEqual(['Biology (2 of 2)']);
    });

    it('has nothing to create once everything is skipped, until renamed', () => {
        setLibrary(['Biology']);
        const { onCreate } = setup();
        click('Skip');
        expect(button('Nothing to create').disabled).toBe(true);

        rename('Cells');
        expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
        click('Create set');
        expect(createdTitles(onCreate)).toEqual(['Cells']);
    });
});

describe('NewSetsPanel while the library is checked', () => {
    it.each([
        ['loading', { data: undefined }],
        ['refetching over a cached list', {}],
    ])('holds Create while %s, without dropping focus', (_name, rest) => {
        setLibrary([], { isFetching: true, ...rest });
        const { onCreate, update } = setup();
        const create = button('Checking your sets…');
        create.focus();
        fireEvent.click(create);
        expect(onCreate).not.toHaveBeenCalled();

        setLibrary(['Biology']);
        update();
        expect(document.activeElement).toBe(button('Create set'));
        click('Create set');
        expect(createdTitles(onCreate)).toEqual(['Biology Copy']);
    });

    it.each([
        ['failed', { isError: true }],
        ['is paused', { isPaused: true }],
    ])('says so and still creates when the check %s', (_name, rest) => {
        setLibrary([], { data: undefined, ...rest });
        const { onCreate } = setup();
        expect(
            screen.getByText(/Couldn't check whether you already have sets/)
        ).toBeTruthy();
        click('Create set');
        expect(createdTitles(onCreate)).toEqual(['Biology']);
    });

    it('creates nothing offline', () => {
        const onLine = vi
            .spyOn(window.navigator, 'onLine', 'get')
            .mockReturnValue(false);
        const { onCreate } = setup();
        click('Create set');
        expect(onCreate).not.toHaveBeenCalled();
        expect(screen.getByText(/You're offline/)).toBeTruthy();

        onLine.mockReturnValue(true);
        click('Create set');
        expect(onCreate).toHaveBeenCalledOnce();
        expect(screen.queryByText(/You're offline/)).toBeNull();
    });
});

describe('NewSetsPanel with Anki decks', () => {
    const verbs = [card('hablar'), card('comer')];
    const nouns = [card('perro')];
    const decks = [
        { title: 'Spanish › Verbs', cards: verbs },
        { title: 'Spanish › Nouns', cards: nouns },
    ];
    const deckPreview = (more: Partial<ImportPreview> = {}) => ({
        cards: [...verbs, ...nouns],
        decks,
        suggestedTitle: 'collection',
        format: 'apkg' as const,
        ...more,
    });

    it('makes one set per deck, named after it, with no title field', () => {
        const { onCreate } = setup(deckPreview());
        expect(screen.queryByRole('textbox', { name: 'Set title' })).toBeNull();
        expect(screen.getByText('New sets')).toBeTruthy();
        expect(screen.getByText('Spanish › Verbs')).toBeTruthy();
        expect(screen.getByText('2 Cards')).toBeTruthy();
        expect(screen.getByText('1 Card')).toBeTruthy();

        click('Create 2 sets');
        expect(createdTitles(onCreate)).toEqual([
            'Spanish › Verbs',
            'Spanish › Nouns',
        ]);
        expect(onCreate.mock.calls[0]![0][1]!.cards).toEqual(nouns);
    });

    it('numbers the parts of a deck that is too big', () => {
        const { onCreate } = setup(
            deckPreview({
                decks: [
                    { title: 'Big', cards: bigDeck() },
                    { title: 'Small', cards: nouns },
                ],
            })
        );
        expect(screen.queryByText(/will be split/)).toBeNull();
        click('Create 3 sets');
        expect(createdTitles(onCreate)).toEqual([
            'Big (1 of 2)',
            'Big (2 of 2)',
            'Small',
        ]);
    });

    it('offers a choice for a deck whose title is taken', () => {
        setLibrary(['Spanish › Nouns']);
        const { onCreate } = setup(deckPreview());
        expect(screen.getAllByRole('button', { name: 'Skip' })).toHaveLength(1);
        click('Skip');
        click('Create set');
        expect(createdTitles(onCreate)).toEqual(['Spanish › Verbs']);
    });

    it('has nothing to create once every deck is skipped', () => {
        setLibrary(['Spanish › Verbs', 'Spanish › Nouns']);
        setup(deckPreview());
        screen
            .getAllByRole('button', { name: 'Skip' })
            .forEach((skip) => fireEvent.click(skip));
        expect(button('Nothing to create').disabled).toBe(true);
    });

    it('keeps what a restored set had, also for a copy', () => {
        setLibrary(['Biology']);
        const details = { labels: ['School'], favorited: true };
        const { onCreate } = setup({
            cards: nouns,
            decks: [
                {
                    title: 'Biology',
                    cards: nouns,
                    categories: ['Cells'],
                    details,
                    source: 0,
                },
            ],
        });
        click('Create set');
        expect(onCreate.mock.calls[0]![0]).toEqual([
            expect.objectContaining({
                title: 'Biology Copy',
                categories: ['Cells'],
                details,
            }),
        ]);
    });

    it('skips only the chosen one of two restored sets with one title', () => {
        setLibrary(['Biology']);
        const first = { title: 'Biology', cards: verbs, source: 0 };
        const second = { title: 'Biology', cards: nouns, source: 1 };
        const { onCreate, update } = setup({ decks: [first, second] });
        fireEvent.click(screen.getAllByRole('button', { name: 'Skip' })[0]!);
        click('Create set');
        expect(onCreate.mock.calls[0]![0].map((set) => set.cards)).toEqual([
            nouns,
        ]);

        // Unticking the skipped set must not hand its choice to the other.
        update({ decks: [second] });
        expect(button('Skip').getAttribute('aria-pressed')).toBe('false');
        expect(button('Create set').disabled).toBe(false);
    });

    it('shows no list and creates nothing once every deck is unticked', () => {
        setup(deckPreview({ cards: [], decks: [] }));
        expect(button('Nothing to create').disabled).toBe(true);
        expect(screen.queryByText('New sets')).toBeNull();
        expect(screen.queryByRole('list')).toBeNull();
    });
});
