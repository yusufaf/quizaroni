// @vitest-environment jsdom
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
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { forwardRef } from 'react';
import { flushSync } from 'react-dom';
import { DEFAULT_USER_RESPONSE, EMPTY_CARD } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import { toast } from 'react-toastify';
import type { Card, CardFileMetadata, Studyset } from 'shared/types';
import { swapSides } from 'shared/utilities/cardSides';
import type { StudysetConflict } from 'shared/utilities/mergeStudyset';
import { HttpError } from 'state/api/apiClient';
import { StudysetConflictError } from 'state/api/studysetsAPI';
import { bookCredits } from '../../testing/textbookCredits';
import CreateSet from './CreateSet';

const muiTheme = createLightTheme();

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: { number?: number }) =>
            o?.number === undefined ? k : `${k}:${o.number}`,
    }),
}));

const router = vi.hoisted(() => ({
    params: { id: 'set-1' } as { id?: string },
    navigate: vi.fn(),
}));
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    useNavigate: () => router.navigate,
    useParams: () => router.params,
}));

// The guard itself is tested with a real router; here, only what the editor
// hands it and does with its answer.
type Blocker = { state: string; reset?: () => void; proceed?: () => void };
const guard = vi.hoisted(() => ({
    dirty: undefined as boolean | undefined,
    allowLeaving: vi.fn(),
    blocker: { state: 'unblocked' } as Blocker,
}));
vi.mock('shared/hooks/useUnsavedChangesGuard', () => ({
    useUnsavedChangesGuard: (dirty: boolean) => {
        guard.dirty = dirty;
        return { blocker: guard.blocker, allowLeaving: guard.allowLeaving };
    },
}));

vi.mock('react-toastify', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
        POSITION: { BOTTOM_LEFT: 'bottom-left' },
    },
}));

vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme }) }));
vi.mock('hooks/useBrowserTitle', () => ({ default: () => undefined }));
type OnFileUploaded = (file: CardFileMetadata, attached: boolean) => void;
const uploads = vi.hoisted(() => new Map<string, unknown>());
const uploadFile = vi.hoisted(() => vi.fn());
vi.mock('hooks/useFileUpload', () => ({
    default: (props: { cardUUID: string; onFileUploaded: unknown }) => {
        uploads.set(props.cardUUID, props.onFileUploaded);
        return { uploadFile: () => uploadFile(props.onFileUploaded) };
    },
}));
vi.mock('components/ScrollToTopFab/ScrollToTopFab', () => ({
    default: () => null,
}));
vi.mock('components/NamedColorsDialog/NamedColorsDialog', () => ({
    default: () => null,
}));
const captured = vi.hoisted(() => ({
    header: undefined as
        | {
              onTitleChange: (e: { target: { value: string } }) => void;
              onLanguagesChange: (changed: object) => void;
              languages: object;
              showSaveDisabledReason: boolean;
              advancedSectionProps: { onClearEmptyCards: () => void };
          }
        | undefined,
    setShowImportModal: undefined as ((open: boolean) => void) | undefined,
    setCards: undefined as ((cards: unknown[]) => void) | undefined,
    swapAll: undefined as (() => void) | undefined,
    existingCredits: undefined as unknown,
    onImportCards: undefined as
        | ((cards: unknown[], credits?: unknown[], languages?: object) => void)
        | undefined,
    queryOptions: undefined as unknown,
}));
vi.mock('./CreateSetHeader', () => ({
    default: (props: NonNullable<typeof captured.header>) => {
        captured.header = props;
        return null;
    },
}));
vi.mock('./SetModificationButtons', () => ({
    default: (props: {
        setShowImportModal: (open: boolean) => void;
        setCardsCallback: (cards: unknown[]) => void;
        onSwapAll: () => void;
    }) => {
        captured.swapAll = props.onSwapAll;
        captured.setShowImportModal = props.setShowImportModal;
        captured.setCards = props.setCardsCallback;
        return null;
    },
}));
vi.mock('./ImportCardsModal/ImportCardsModal', () => ({
    default: (props: {
        onImportCards: NonNullable<typeof captured.onImportCards>;
        existingCredits?: unknown[];
    }) => {
        captured.existingCredits = props.existingCredits;
        captured.onImportCards = props.onImportCards;
        return null;
    },
}));

vi.mock('state/api/imagesAPI', () => ({
    useImageSearchEnabled: () => false,
}));
vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: DEFAULT_USER_RESPONSE }),
}));

const cards = ['a', 'b', 'c'].map((id) => ({
    ...EMPTY_CARD,
    cardUUID: `card-${id}`,
    term: `term ${id}`,
    definition: `definition ${id}`,
}));
// One stable object per hook, like react-query returns for unchanged data.
const studysetResult = vi.hoisted(() => ({
    data: undefined as unknown,
    isLoading: false,
    isSuccess: true,
    isFetching: false,
    isPaused: false,
    isFetchedAfterMount: true,
    error: null as unknown,
    refetch: vi.fn(),
}));
studysetResult.data = {
    studyset: { cards, description: '', labels: [], title: 'Set' },
};
const mutations = vi.hoisted(() => ({
    create: { mutate: vi.fn() },
    update: { mutate: vi.fn() },
}));
vi.mock('state/api/studysetsAPI', () => ({
    useGetStudyset: (_request: unknown, options: unknown) => {
        captured.queryOptions = options;
        return studysetResult;
    },
    useCreateStudyset: () => mutations.create,
    useUpdateStudyset: () => mutations.update,
    StudysetConflictError: class extends Error {
        constructor(
            public current: unknown,
            public conflicts: unknown
        ) {
            super();
        }
    },
}));

// Counts how often each card's text fields render, by the field's text.
const fieldRenders = vi.hoisted(() => new Map<string, number>());
vi.mock('./NewCardInput/GrowingTextarea', async (importOriginal) => {
    const { default: Actual } =
        await importOriginal<typeof import('./NewCardInput/GrowingTextarea')>();
    const Counted = forwardRef<
        HTMLTextAreaElement,
        React.ComponentPropsWithoutRef<'textarea'>
    >((props, ref) => {
        const text = String(props.value);
        fieldRenders.set(text, (fieldRenders.get(text) ?? 0) + 1);
        return <Actual {...props} ref={ref} />;
    });
    return { default: Counted };
});

const withTheme = () => (
    <ThemeProvider theme={muiTheme}>
        <CreateSet />
    </ThemeProvider>
);
const renderCreateSet = () => render(withTheme());

const terms = () =>
    screen
        .getAllByPlaceholderText('create.enterTerm')
        .map((el) => (el as HTMLTextAreaElement).value);

describe('CreateSet card editor', () => {
    beforeEach(() => {
        fieldRenders.clear();
    });

    it('renders every card from the loaded set', () => {
        renderCreateSet();
        expect(terms()).toEqual(['term a', 'term b', 'term c']);
    });

    it('re-renders only the edited card when typing', async () => {
        renderCreateSet();
        // Let dnd-kit finish its post-mount measuring before counting.
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
        });
        fieldRenders.clear();

        const [firstTerm] = screen.getAllByPlaceholderText('create.enterTerm');
        fireEvent.change(firstTerm as Element, {
            target: { value: 'edited' },
        });

        expect(terms()).toEqual(['edited', 'term b', 'term c']);
        // The card has two fields, and both render with it.
        expect([...fieldRenders.keys()].sort()).toEqual([
            'definition a',
            'edited',
        ]);
    });

    it('adds a card without rendering the others, and renumbers them', () => {
        renderCreateSet();
        fieldRenders.clear();
        fireEvent.click(
            screen.getAllByTitle('create.addCardBelow')[0] as Element
        );

        expect([...fieldRenders.keys()]).toEqual(['']);
        expect(
            screen
                .getAllByRole('heading', { level: 3 })
                .map((h) => h.textContent)
        ).toEqual([1, 2, 3, 4].map((n) => `create.cardNumber:${n}`));
        const field = (name: string) =>
            screen.getByRole<HTMLTextAreaElement>('textbox', { name }).value;
        expect(field('create.termLabel:3')).toBe('term b');
        expect(field('create.definitionLabel:4')).toBe('definition c');
        expect(
            screen.getByRole('button', { name: 'create.addImageToTerm:4' })
        ).toBeTruthy();
    });

    it('edits the right one of two cards that share a UUID (#382)', () => {
        const loaded = studysetResult.data;
        studysetResult.data = {
            studyset: {
                cards: [cards[0], { ...cards[0], term: 'twin' }],
                description: '',
                labels: [],
                title: 'Set',
            },
        };
        try {
            renderCreateSet();
            for (const value of ['twin x', 'twin xy']) {
                fireEvent.change(
                    screen.getAllByPlaceholderText(
                        'create.enterTerm'
                    )[1] as Element,
                    { target: { value } }
                );
            }
            expect(terms()).toEqual(['term a', 'twin xy']);
        } finally {
            studysetResult.data = loaded;
        }
    });

    it('keeps the edited value across further edits to other cards', () => {
        renderCreateSet();
        const inputs = screen.getAllByPlaceholderText('create.enterTerm');
        fireEvent.change(inputs[0] as Element, { target: { value: 'one' } });
        fireEvent.change(inputs[2] as Element, { target: { value: 'three' } });
        expect(terms()).toEqual(['one', 'term b', 'three']);
    });

    it('deletes the card whose button was clicked, using the latest cards', () => {
        renderCreateSet();
        // Edit first so the delete acts on cards newer than the first render.
        const inputs = screen.getAllByPlaceholderText('create.enterTerm');
        fireEvent.change(inputs[0] as Element, { target: { value: 'edited' } });

        fireEvent.click(
            screen.getAllByLabelText('create.deleteCard')[1] as Element
        );

        expect(terms()).toEqual(['edited', 'term c']);
    });

    const undo = (key = 'z') =>
        fireEvent.keyDown(document, { key, ctrlKey: true, altKey: true });

    it('undoes each deletion once, most recent first (#811)', () => {
        renderCreateSet();

        fireEvent.click(
            screen.getAllByLabelText('create.deleteCard')[1] as Element
        );
        fireEvent.click(
            screen.getAllByLabelText('create.deleteCard')[0] as Element
        );
        expect(terms()).toEqual(['term c']);

        undo();
        expect(terms()).toEqual(['term a', 'term c']);
        undo();
        expect(terms()).toEqual(['term a', 'term b', 'term c']);
        undo();
        expect(terms()).toEqual(['term a', 'term b', 'term c']);
    });

    it('keeps the text typed into an added card on undo (#835)', () => {
        renderCreateSet();
        fireEvent.click(screen.getByText('create.addCard'));
        fireEvent.change(
            screen.getAllByPlaceholderText('create.enterTerm')[3]!,
            {
                target: { value: 'keep this' },
            }
        );
        undo();
        expect(terms()).toEqual(['term a', 'term b', 'term c', 'keep this']);
    });

    it('undoes a blank addition with Caps Lock on (#835)', () => {
        renderCreateSet();
        fireEvent.click(screen.getAllByTitle('create.addCardBelow')[0]!);
        expect(terms()[1]).toBe('');
        undo('Z');
        expect(terms()).toEqual(['term a', 'term b', 'term c']);
    });

    const startUpload = (input: Element) => {
        const upload = Promise.withResolvers<CardFileMetadata>();
        uploadFile.mockImplementationOnce(async (done: OnFileUploaded) =>
            done(await upload.promise, false)
        );
        const file = new File(['image'], 'leaf.png', { type: 'image/png' });
        fireEvent.change(input, { target: { files: [file] } });
        return upload;
    };

    it('undoes a later blank card but keeps the uploading card and its image (#918)', async () => {
        renderCreateSet();
        fireEvent.click(screen.getByText('create.addCard'));
        const inputs = document.querySelectorAll('input[type="file"]');
        const upload = startUpload(inputs[inputs.length - 2]!);
        fireEvent.click(screen.getAllByTitle('create.addCardBelow')[0]!);
        undo();
        expect(terms()).toEqual(['term a', 'term b', 'term c', '']);
        undo();
        expect(terms()).toEqual(['term a', 'term b', 'term c', '']);

        const file: CardFileMetadata = {
            association: 'term',
            key: 'leaf',
            name: 'leaf.png',
            signedURL: '/leaf.png',
            size: 5,
        };
        await act(async () => upload.resolve(file));
        expect(screen.getByAltText(file.name)).toBeTruthy();
        save();
        const { cards } = lastCall(mutations.update.mutate)[0].updates as {
            cards: Card[];
        };
        expect(cards[3]!.files).toEqual([file]);
    });

    it('can undo a blank addition again once both uploads fail (#918)', async () => {
        renderCreateSet();
        fireEvent.click(screen.getAllByTitle('create.addCardBelow')[0]!);
        const inputs = document.querySelectorAll('input[type="file"]');
        const term = startUpload(inputs[2]!);
        const definition = startUpload(inputs[3]!);
        await act(async () => definition.reject(new Error('failed')));
        undo();
        expect(terms()).toEqual(['term a', '', 'term b', 'term c']);
        await act(async () => term.reject(new Error('failed')));
        undo();
        expect(terms()).toEqual(['term a', 'term b', 'term c']);
    });

    it('restores a card after its edited neighbour when reordered (#835)', () => {
        renderCreateSet();
        fireEvent.click(screen.getAllByLabelText('create.deleteCard')[1]!);
        act(() =>
            captured.setCards!([cards[2], { ...cards[0], term: 'changed' }])
        );
        undo();
        expect(terms()).toEqual(['term c', 'changed', 'term b']);
    });

    it('follows the original neighbour even when two UUIDs match (#382, #835)', () => {
        renderCreateSet();
        const twin = { ...cards[0], term: 'twin' };
        act(() => captured.setCards!([cards[0], cards[1], twin]));
        fireEvent.click(screen.getAllByLabelText('create.deleteCard')[1]!);
        act(() => captured.setCards!([twin, cards[0]]));
        undo();
        expect(terms()).toEqual(['twin', 'term a', 'term b']);
    });

    it('restores a former first card before its neighbour after a reorder (#835)', () => {
        renderCreateSet();
        fireEvent.click(screen.getAllByLabelText('create.deleteCard')[0]!);
        act(() => captured.setCards!([cards[2], cards[1]]));
        undo();
        expect(terms()).toEqual(['term c', 'term a', 'term b']);
    });

    it.each([
        [
            'duplicate',
            () =>
                fireEvent.click(
                    screen.getAllByLabelText('create.duplicateCard')[0]!
                ),
        ],
        [
            'swap one',
            () =>
                fireEvent.click(
                    screen.getAllByLabelText('create.swapTermDefinition')[0]!
                ),
        ],
        ['swap all', () => captured.swapAll!()],
        [
            'import',
            () => {
                flushSync(() => captured.setShowImportModal!(true));
                captured.onImportCards!([
                    { ...cards[0], cardUUID: 'imported' },
                ]);
            },
        ],
    ] as const)(
        'does not reach past %s to undo an older deletion (#835)',
        (_, change) => {
            renderCreateSet();
            fireEvent.click(screen.getAllByLabelText('create.deleteCard')[1]!);
            act(() => {
                change();
            });
            const current = terms();
            expect(current).not.toContain('term b');
            undo();
            expect(terms()).toEqual(current);
        }
    );

    it('does not undo a deletion after clearing empty cards (#835)', () => {
        renderCreateSet();
        fireEvent.click(screen.getByText('create.addCard'));
        fireEvent.click(screen.getAllByLabelText('create.deleteCard')[1]!);
        act(() => captured.header!.advancedSectionProps.onClearEmptyCards());
        expect(terms()).toEqual(['term a', 'term c']);
        undo();
        expect(terms()).toEqual(['term a', 'term c']);
    });

    it('adds a card below the clicked one, and not below the last card', () => {
        renderCreateSet();
        expect(screen.getAllByTitle('create.addCardBelow')).toHaveLength(2);

        fireEvent.click(
            screen.getAllByTitle('create.addCardBelow')[0] as Element
        );

        expect(terms()).toEqual(['term a', '', 'term b', 'term c']);
        expect(screen.getAllByTitle('create.addCardBelow')).toHaveLength(3);
    });

    it('swaps and duplicates using the latest cards', () => {
        renderCreateSet();
        const inputs = screen.getAllByPlaceholderText('create.enterTerm');
        fireEvent.change(inputs[1] as Element, { target: { value: 'edited' } });

        fireEvent.click(
            screen.getAllByLabelText('create.swapTermDefinition')[1] as Element
        );
        expect(terms()[1]).toBe('definition b');

        fireEvent.click(
            screen.getAllByLabelText('create.duplicateCard')[0] as Element
        );
        expect(terms()).toHaveLength(4);
        expect(terms()[3]).toBe('term a');
    });

    it('adds imported cards after the existing ones', () => {
        renderCreateSet();
        act(() => captured.setShowImportModal?.(true));
        act(() =>
            captured.onImportCards?.(
                ['d', 'e'].map((id) => ({
                    ...EMPTY_CARD,
                    cardUUID: `card-${id}`,
                    term: `term ${id}`,
                }))
            )
        );

        expect(terms()).toEqual([
            'term a',
            'term b',
            'term c',
            'term d',
            'term e',
        ]);
    });

    // An upload to it may still be running, and its progress is kept by its id.
    it('keeps the blank cards of a saved set when importing', () => {
        renderCreateSet();
        const inputs = screen.getAllByPlaceholderText('create.enterTerm');
        fireEvent.change(inputs[2] as Element, { target: { value: '' } });
        fireEvent.change(
            screen.getAllByPlaceholderText(
                'create.enterDefinition'
            )[2] as Element,
            { target: { value: '' } }
        );
        act(() => captured.setShowImportModal!(true));
        act(() =>
            captured.onImportCards!([
                { ...cards[0], cardUUID: 'd', term: 'term d' },
            ])
        );
        expect(terms()).toEqual(['term a', 'term b', '', 'term d']);
    });

    describe('importing into a new set (#777)', () => {
        const importTwo = () => {
            act(() => captured.setShowImportModal!(true));
            act(() => captured.onImportCards!(cards.slice(0, 2)));
        };
        const loaded = studysetResult.data;

        beforeEach(() => {
            router.params = {};
            studysetResult.data = undefined;
        });

        afterEach(() => {
            router.params = { id: 'set-1' };
            studysetResult.data = loaded;
        });

        it('drops the empty starter card', () => {
            renderCreateSet();
            expect(terms()).toEqual(['']);
            importTwo();
            expect(terms()).toEqual(['term a', 'term b']);
        });

        it('keeps the starter card when nothing is imported', () => {
            renderCreateSet();
            act(() => captured.setShowImportModal!(true));
            act(() => captured.onImportCards!([]));
            expect(terms()).toEqual(['']);
        });

        it('keeps a card the user had started', () => {
            renderCreateSet();
            fireEvent.change(
                screen.getByPlaceholderText('create.enterDefinition'),
                { target: { value: 'started' } }
            );
            importTwo();
            expect(terms()).toEqual(['', 'term a', 'term b']);
        });
    });

    it('hints both copies of a duplicate and renumbers after a delete', async () => {
        renderCreateSet();
        const definitions = () =>
            screen.getAllByPlaceholderText('create.enterDefinition');
        fireEvent.change(
            screen.getAllByPlaceholderText('create.enterTerm')[2] as Element,
            { target: { value: 'Term A' } }
        );
        fireEvent.change(definitions()[2] as Element, {
            target: { value: 'definition a' },
        });

        expect(
            await screen.findByText('create.duplicateOfCard:3')
        ).toBeTruthy();
        expect(screen.getByText('create.duplicateOfCard:1')).toBeTruthy();

        fireEvent.click(
            screen.getAllByLabelText('create.deleteCard')[1] as Element
        );
        expect(
            await screen.findByText('create.duplicateOfCard:2')
        ).toBeTruthy();
        expect(screen.getByText('create.duplicateOfCard:1')).toBeTruthy();

        fireEvent.change(definitions()[1] as Element, {
            target: { value: 'something else' },
        });
        await act(async () => undefined);
        expect(screen.queryByText(/create\.duplicateOfCard/)).toBeNull();
        expect(screen.getAllByText(/create\.sameTermAsCard/)).toHaveLength(2);
    });
});

type Callbacks = { onSuccess: () => void; onError: (error: unknown) => void };
const lastCall = (mutate: ReturnType<typeof vi.fn>) =>
    mutate.mock.calls.at(-1) as [Record<string, unknown>, Callbacks];
const save = () =>
    fireEvent.click(screen.getByRole('button', { name: 'create.saveChanges' }));

describe('CreateSet save', () => {
    const loaded = studysetResult.data;

    beforeEach(() => {
        vi.clearAllMocks();
        router.params = { id: 'set-1' };
        studysetResult.data = loaded;
        studysetResult.isSuccess = true;
    });

    it('announces duplicate terms, permits saving, and clears the warning after an edit', async () => {
        renderCreateSet();
        const term = screen.getAllByPlaceholderText('create.enterTerm')[1];
        if (!term) throw new Error('Expected a second term field');

        fireEvent.change(term, { target: { value: '  TERM A  ' } });
        const status = await screen.findByText('create.sameTermAsCard:1');
        expect(status.getAttribute('role')).toBe('status');
        save();
        expect(mutations.update.mutate).toHaveBeenCalledTimes(1);

        fireEvent.change(term, { target: { value: 'different term' } });
        await waitFor(() => expect(status.textContent).toBe(''));
    });

    it.each([
        ['a new set', {}, mutations.create.mutate],
        ['a saved set', { id: 'set-1' }, mutations.update.mutate],
    ])('saves the credits of imported cards with %s', (_n, params, mutate) => {
        const credits = bookCredits(1);
        router.params = params;
        renderCreateSet();
        act(() => captured.header!.onTitleChange({ target: { value: 'New' } }));
        act(() => captured.setShowImportModal!(true));
        act(() => captured.onImportCards!([cards[0]], credits));
        expect(screen.getByText('Access for free at')).toBeTruthy();
        // So another import can warn about its license before saving.
        expect(captured.existingCredits).toEqual(credits);

        save();
        const [payload] = lastCall(mutate);
        expect(payload.updates ?? payload).toMatchObject({ credits });
    });

    it('drops the credits of imported cards that were all removed', () => {
        renderCreateSet();
        const imported = { ...cards[0], cardUUID: 'imported' };
        act(() => captured.setShowImportModal!(true));
        act(() => captured.onImportCards!([imported], bookCredits(1)));
        act(() => captured.setCards!(cards));
        expect(screen.queryByText('Access for free at')).toBeNull();
        act(() => captured.header!.onTitleChange({ target: { value: 'New' } }));

        save();
        const [{ updates }] = lastCall(mutations.update.mutate);
        expect(updates).not.toHaveProperty('credits');
    });

    it('keeps the credits when a retry gives the cards new ids', () => {
        router.params = {};
        const credits = bookCredits(1);
        renderCreateSet();
        act(() => captured.header!.onTitleChange({ target: { value: 'New' } }));
        act(() => captured.setShowImportModal!(true));
        act(() => captured.onImportCards!([cards[0]], credits));
        save();
        const [, { onError }] = lastCall(mutations.create.mutate);
        act(() => onError(new HttpError(409, 'changed')));

        save();
        expect(lastCall(mutations.create.mutate)[0]).toMatchObject({ credits });
    });

    it('sends no credits when nothing credited was imported', () => {
        renderCreateSet();
        act(() => captured.header!.onTitleChange({ target: { value: 'New' } }));
        save();
        const [{ updates }] = lastCall(mutations.update.mutate);
        expect(updates).not.toHaveProperty('credits');
    });

    it('saves a language, and only when it changed', () => {
        renderCreateSet();
        save();
        expect(lastCall(mutations.update.mutate)[0].updates).not.toHaveProperty(
            'metadata'
        );

        act(() => captured.header!.onLanguagesChange({ termLanguage: 'es' }));
        save();
        // Not the other side, which may have changed elsewhere.
        expect(lastCall(mutations.update.mutate)[0]).toHaveProperty(
            'updates.metadata',
            { termLanguage: 'es' }
        );
    });

    it('swaps the languages with the sides of every card', () => {
        const { studyset } = loaded as { studyset: object };
        studysetResult.data = {
            studyset: { ...studyset, metadata: { termLanguage: 'es' } },
        };
        renderCreateSet();
        act(() => captured.swapAll!());
        save();
        expect(lastCall(mutations.update.mutate)[0]).toMatchObject({
            updates: {
                cards: [
                    { term: 'definition a', definition: 'term a' },
                    { term: 'definition b', definition: 'term b' },
                    { term: 'definition c', definition: 'term c' },
                ],
                metadata: { termLanguage: '', definitionLanguage: 'es' },
            },
        });
    });

    it('takes the languages of an imported set only into an empty one', () => {
        const languages = { termLanguage: 'fr', definitionLanguage: 'en' };
        const importOne = () => {
            act(() => captured.setShowImportModal!(true));
            act(() =>
                captured.onImportCards!([cards[0]], undefined, languages)
            );
        };
        const { unmount } = renderCreateSet();
        importOne();
        expect(captured.header!.languages).toEqual({
            termLanguage: '',
            definitionLanguage: '',
        });
        unmount();

        router.params = {};
        studysetResult.data = undefined;
        renderCreateSet();
        importOne();
        expect(captured.header!.languages).toEqual(languages);
    });

    it('creates the set on the first save at /create (#554)', () => {
        router.params = {};
        studysetResult.data = undefined;
        studysetResult.isSuccess = false;
        renderCreateSet();
        act(() => captured.header!.onTitleChange({ target: { value: 'New' } }));
        fireEvent.change(screen.getByPlaceholderText('create.enterTerm'), {
            target: { value: 'typed term' },
        });

        save();
        const [studyset, { onSuccess }] = lastCall(mutations.create.mutate);
        expect(studyset).toMatchObject({
            title: 'New',
            cards: [expect.objectContaining({ term: 'typed term' })],
        });
        expect(mutations.update.mutate).not.toHaveBeenCalled();

        onSuccess();
        expect(router.navigate).toHaveBeenCalledWith(
            `/view/${String(studyset.studysetUUID)}`,
            { state: { saved: true } }
        );
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('retries a failed create with the same set id', () => {
        router.params = {};
        studysetResult.data = undefined;
        studysetResult.isSuccess = false;
        renderCreateSet();
        act(() => captured.header!.onTitleChange({ target: { value: 'New' } }));

        save();
        const [first, { onError }] = lastCall(mutations.create.mutate);
        onError(new Error('offline'));
        expect(toast.error).toHaveBeenCalledWith(
            'create.saveFailed',
            expect.anything()
        );
        expect(router.navigate).not.toHaveBeenCalled();

        save();
        expect(lastCall(mutations.create.mutate)[0].studysetUUID).toBe(
            first.studysetUUID
        );
    });

    it.each([
        [new HttpError(413, 'body too large'), 'create.tooLarge'],
        [new HttpError(413, '', '{"code":"SET_LIMIT"}'), 'errors.tooManySets'],
    ])(
        'shows the specific error when creating a set (%s)',
        (error, message) => {
            router.params = {};
            studysetResult.data = undefined;
            studysetResult.isSuccess = false;
            renderCreateSet();
            act(() =>
                captured.header!.onTitleChange({ target: { value: 'New' } })
            );
            save();
            const [, { onError }] = lastCall(mutations.create.mutate);
            onError(error);
            expect(toast.error).toHaveBeenCalledWith(
                message,
                expect.anything()
            );
        }
    );

    it('makes a separate set when the id was already used and edited (#610)', () => {
        router.params = {};
        studysetResult.data = undefined;
        studysetResult.isSuccess = false;
        renderCreateSet();
        act(() => captured.header!.onTitleChange({ target: { value: 'New' } }));
        fireEvent.change(screen.getByPlaceholderText('create.enterTerm'), {
            target: { value: 'typed term' },
        });

        save();
        const [first, { onError }] = lastCall(mutations.create.mutate);
        act(() => onError(new HttpError(409, 'changed')));
        expect(toast.error).toHaveBeenCalledTimes(1);

        save();
        const [second] = lastCall(mutations.create.mutate);
        expect(second.studysetUUID).not.toBe(first.studysetUUID);
        const [before] = first.cards as Card[];
        const [after] = second.cards as Card[];
        // Progress is stored per card id, so the two sets can't share them.
        expect(after!.cardUUID).not.toBe(before!.cardUUID);
        expect({ ...after, cardUUID: '' }).toEqual({ ...before, cardUUID: '' });
    });

    it('saves swapped cards while the list still shows the old ones', async () => {
        const many = Array.from({ length: 100 }, (_, i) => ({
            ...EMPTY_CARD,
            cardUUID: `card-${i}`,
            term: `term ${i}`,
            definition: `definition ${i}`,
        }));
        studysetResult.data = {
            studyset: {
                cards: many,
                description: '',
                labels: [],
                title: 'Set',
            },
        };
        renderCreateSet();
        // Without act, which would also run the background render.
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
        try {
            const swapped = many.map(swapSides);
            flushSync(() => captured.setCards?.(swapped));
            expect(document.querySelector('[inert]')).toBeTruthy();
            save();
            const [request] = lastCall(mutations.update.mutate);
            expect(request).toMatchObject({ updates: { cards: swapped } });
            await vi.waitFor(
                () => expect(document.querySelector('[inert]')).toBeNull(),
                10_000
            );
        } finally {
            vi.unstubAllGlobals();
        }
    }, 30_000);

    it('updates an existing set and opens it without a toast (#555)', () => {
        renderCreateSet();

        save();
        const [request, { onSuccess }] = lastCall(mutations.update.mutate);
        expect(request.studysetUUID).toBe('set-1');
        expect(mutations.create.mutate).not.toHaveBeenCalled();

        onSuccess();
        expect(router.navigate).toHaveBeenCalledWith('/view/set-1', {
            state: { saved: true },
        });
        expect(toast.success).not.toHaveBeenCalled();
    });
});

describe('CreateSet save disabled reason (#406)', () => {
    const loaded = studysetResult.data;
    afterEach(() => {
        studysetResult.data = loaded;
        studysetResult.isSuccess = true;
        router.params = { id: 'set-1' };
    });

    const reasonShown = () => captured.header!.showSaveDisabledReason;

    it('waits for the set to load, then follows the title', () => {
        studysetResult.data = undefined;
        studysetResult.isSuccess = false;
        captured.header = undefined;
        const { rerender } = renderCreateSet();
        expect(captured.header).toBeUndefined();

        studysetResult.data = loaded;
        studysetResult.isSuccess = true;
        rerender(withTheme());
        expect(reasonShown()).toBe(false);

        act(() => captured.header!.onTitleChange({ target: { value: '' } }));
        expect(reasonShown()).toBe(true);
    });

    it('shows at once at /create', () => {
        router.params = {};
        studysetResult.data = undefined;
        studysetResult.isSuccess = false;
        renderCreateSet();
        expect(reasonShown()).toBe(true);
    });
});

// #610: the set was changed elsewhere while the editor was open.
describe('CreateSet save conflicts', () => {
    const base = (studysetResult.data as { studyset: Studyset }).studyset;
    const [a, b, c] = base.cards as [Card, Card, Card];
    const newer = (changes: Partial<Studyset>) => ({ ...base, ...changes });

    beforeEach(() => {
        vi.clearAllMocks();
        router.params = { id: 'set-1' };
    });

    const typeTerm = (value: string) =>
        fireEvent.change(
            screen.getAllByPlaceholderText('create.enterTerm')[0] as Element,
            { target: { value } }
        );
    const request = () => lastCall(mutations.update.mutate)[0];
    const refuse = (current: Studyset, conflicts: StudysetConflict[]) =>
        act(() =>
            lastCall(mutations.update.mutate)[1].onError(
                new StudysetConflictError(current, conflicts)
            )
        );
    const click = (name: string) =>
        fireEvent.click(screen.getByRole('button', { name }));

    it('sends only what the editor edits, with the copy it loaded', () => {
        renderCreateSet();
        typeTerm('mine');
        save();
        expect(request()).toEqual({
            studysetUUID: 'set-1',
            updates: {
                title: 'Set',
                description: '',
                labels: [],
                cards: [{ ...a, term: 'mine' }, b, c],
            },
            base,
        });
    });

    it('asks about an overlap and saves the version picked', () => {
        const theirs = { ...a, term: 'theirs' };
        const added = { ...a, cardUUID: 'card-new' };
        const current = newer({ cards: [theirs, b, c, added] });
        for (const [button, term] of [
            ['create.conflict.keepMine', 'mine'],
            ['create.conflict.keepTheirs', 'theirs'],
        ] as const) {
            const { unmount } = renderCreateSet();
            typeTerm('mine');
            save();
            refuse(current, [
                {
                    kind: 'card',
                    cardUUID: a.cardUUID,
                    mine: { ...a, term: 'mine' },
                    theirs,
                },
            ]);
            expect(screen.getByRole('dialog')).toBeTruthy();
            expect(router.navigate).not.toHaveBeenCalled();

            click(button);
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(request()).toMatchObject({
                updates: { cards: [{ ...a, term }, b, c, added] },
                base: current,
            });
            unmount();
        }
    });

    it('asks about the card order and saves the order picked', () => {
        const current = newer({ cards: [c, b, a] });
        renderCreateSet();
        act(() => captured.setCards?.([b, a, c]));
        save();
        refuse(current, [{ kind: 'order' }]);
        expect(screen.getByText('create.conflict.order')).toBeTruthy();

        click('create.conflict.keepTheirs');
        expect(request()).toMatchObject({
            updates: { cards: [c, b, a] },
            base: current,
        });
    });

    it('keeps the typed text after Cancel', () => {
        renderCreateSet();
        typeTerm('mine');
        save();
        refuse(newer({ title: 'Theirs' }), [
            { kind: 'field', field: 'title', mine: 'Set', theirs: 'Theirs' },
        ]);
        click('buttons.cancel');
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(mutations.update.mutate).toHaveBeenCalledTimes(1);
        expect(terms()[0]).toBe('mine');

        save();
        expect(request().base).toEqual(base);
    });

    it.each([
        ['counts an upload the server attached as already saved', true],
        ['keeps an upload the server could not attach as a change', false],
    ])('%s', (_name, attached) => {
        const file = { key: 'k', association: 'term' } as CardFileMetadata;
        renderCreateSet();
        act(() => (uploads.get(a.cardUUID) as OnFileUploaded)(file, attached));
        save();
        const sent = request() as {
            updates: { cards: Card[] };
            base: Studyset;
        };
        expect(sent.updates.cards[0]!.files).toEqual([file]);
        expect(sent.base.cards[0]!.files).toEqual(attached ? [file] : []);
    });
});

// #612: saving the set's "last viewed" time, or any refetch, hands the editor a
// new copy of the set it already shows.
describe('CreateSet refetch of the open set (#612)', () => {
    const loaded = studysetResult.data as { studyset: Studyset };
    const restore = () => {
        router.params = { id: 'set-1' };
        studysetResult.data = loaded;
        studysetResult.isSuccess = true;
    };

    beforeEach(() => {
        vi.clearAllMocks();
        restore();
    });
    afterEach(restore);

    const rerenderCreateSet = (view: ReturnType<typeof renderCreateSet>) =>
        view.rerender(
            <ThemeProvider theme={muiTheme}>
                <CreateSet />
            </ThemeProvider>
        );
    const typeTerm = (value: string) =>
        fireEvent.change(
            screen.getAllByPlaceholderText('create.enterTerm')[0] as Element,
            { target: { value } }
        );

    it('keeps typed text when a refetch of the same set lands after typing', () => {
        const view = renderCreateSet();
        typeTerm('mine');

        studysetResult.data = {
            studyset: {
                ...loaded.studyset,
                lastViewed: '2026-12-21T00:00:00Z',
            },
        };
        rerenderCreateSet(view);
        expect(terms()[0]).toBe('mine');

        save();
        const [request] = lastCall(mutations.update.mutate);
        expect(request.base).toBe(loaded.studyset);
    });

    it('loads a refetched copy while nothing was edited', () => {
        const view = renderCreateSet();
        const [first, ...rest] = loaded.studyset.cards;
        studysetResult.data = {
            studyset: {
                ...loaded.studyset,
                cards: [{ ...first!, term: 'newer' }, ...rest],
            },
        };
        rerenderCreateSet(view);
        expect(terms()[0]).toBe('newer');
    });

    it('loads a different set when the id changes', () => {
        const view = renderCreateSet();
        typeTerm('mine');

        router.params = { id: 'set-2' };
        studysetResult.data = {
            studyset: {
                ...loaded.studyset,
                cards: [{ ...EMPTY_CARD, cardUUID: 'card-x', term: 'x' }],
            },
        };
        rerenderCreateSet(view);
        expect(terms()).toEqual(['x']);
    });
});

describe('CreateSet for a set that has not loaded (#175)', () => {
    const loaded = studysetResult.data;
    const restore = () => {
        router.params = { id: 'set-1' };
        Object.assign(studysetResult, {
            data: loaded,
            error: null,
            isLoading: false,
            isSuccess: true,
            isFetching: false,
            isPaused: false,
            isFetchedAfterMount: true,
        });
    };
    const notLoaded = (state: Partial<typeof studysetResult>) =>
        Object.assign(studysetResult, {
            data: undefined,
            isSuccess: false,
            ...state,
        });

    beforeEach(() => {
        vi.clearAllMocks();
        restore();
    });
    afterEach(restore);

    const expectNoForm = () => {
        expect(screen.queryByPlaceholderText('create.enterTerm')).toBeNull();
        expect(
            screen.queryByRole('button', { name: 'create.saveChanges' })
        ).toBeNull();
        expect(mutations.update.mutate).not.toHaveBeenCalled();
    };

    it('sends a set outside the library to its set page', () => {
        notLoaded({ error: new HttpError(404, 'not found') });
        renderCreateSet();
        expectNoForm();
        expect(router.navigate).toHaveBeenCalledWith('/view/set-1', {
            replace: true,
        });
        expect(toast.info).toHaveBeenCalledWith(
            'create.notInLibrary',
            expect.anything()
        );
    });

    it('does the same when a stale copy was cached', () => {
        studysetResult.error = new HttpError(404, 'not found');
        renderCreateSet();
        expectNoForm();
        expect(router.navigate).toHaveBeenCalledTimes(1);
    });

    it('keeps typed changes when the set turns out to be deleted', () => {
        const view = renderCreateSet();
        fireEvent.change(
            screen.getAllByPlaceholderText('create.enterTerm')[0] as Element,
            { target: { value: 'mine' } }
        );
        studysetResult.error = new HttpError(404, 'not found');
        view.rerender(withTheme());
        expect(terms()[0]).toBe('mine');

        // Undoing the change must not close the editor either.
        fireEvent.change(
            screen.getAllByPlaceholderText('create.enterTerm')[0] as Element,
            { target: { value: 'term a' } }
        );
        expect(guard.dirty).toBe(false);
        expect(terms()[0]).toBe('term a');
        expect(router.navigate).not.toHaveBeenCalled();
    });

    it('leaves when an unedited set turns out to be deleted', () => {
        const view = renderCreateSet();
        studysetResult.error = new HttpError(404, 'not found');
        view.rerender(withTheme());
        expectNoForm();
        expect(router.navigate).toHaveBeenCalledTimes(1);
    });

    it('fills the form from a cached set whose last refetch failed', () => {
        Object.assign(studysetResult, {
            error: new HttpError(500, 'broken'),
            isSuccess: false,
        });
        renderCreateSet();
        expect(terms()).toEqual(['term a', 'term b', 'term c']);
        save();
        const [{ updates }] = lastCall(mutations.update.mutate);
        expect(updates).toMatchObject({ title: 'Set', cards });
    });

    it('sends the request even when the browser is offline', () => {
        renderCreateSet();
        expect(captured.queryOptions).toMatchObject({ networkMode: 'always' });
    });

    it('shows progress, not a blank form, while loading', () => {
        notLoaded({ isLoading: true });
        renderCreateSet();
        expectNoForm();
        expect(screen.getByRole('progressbar')).toBeTruthy();
    });

    it('offers a retry when the set fails to load', () => {
        notLoaded({ error: new HttpError(500, 'broken') });
        renderCreateSet();
        expectNoForm();
        expect(router.navigate).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: /retry/ }));
        expect(studysetResult.refetch).toHaveBeenCalledTimes(1);
    });

    it('says a cached set could not be refreshed', () => {
        studysetResult.error = new HttpError(500, 'broken');
        renderCreateSet();
        expect(screen.getByText('create.refreshFailed')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'buttons.retry' }));
        expect(studysetResult.refetch).toHaveBeenCalledTimes(1);
    });

    it("can't retry twice at once", () => {
        Object.assign(studysetResult, {
            error: new HttpError(500, 'broken'),
            isFetching: true,
        });
        renderCreateSet();
        expect(
            screen.getByRole<HTMLButtonElement>('button', {
                name: 'buttons.retry',
            }).disabled
        ).toBe(true);
    });

    it("waits for this page's own refresh before saying it failed", () => {
        Object.assign(studysetResult, {
            error: new HttpError(500, 'broken'),
            isFetchedAfterMount: false,
        });
        renderCreateSet();
        expect(terms()[0]).toBe('term a');
        expect(screen.queryByText('create.refreshFailed')).toBeNull();
    });

    it('shows no refresh notice for a deleted set kept open', () => {
        const view = renderCreateSet();
        fireEvent.change(
            screen.getAllByPlaceholderText('create.enterTerm')[0] as Element,
            { target: { value: 'mine' } }
        );
        studysetResult.error = new HttpError(404, 'not found');
        view.rerender(withTheme());
        expect(terms()[0]).toBe('mine');
        expect(screen.queryByText('create.refreshFailed')).toBeNull();
    });
});

describe('CreateSet unsaved changes (#613)', () => {
    const loaded = studysetResult.data as { studyset: Studyset };
    const restore = () => {
        router.params = { id: 'set-1' };
        studysetResult.data = loaded;
        studysetResult.isSuccess = true;
        guard.blocker = { state: 'unblocked' };
    };

    beforeEach(() => {
        vi.clearAllMocks();
        restore();
    });
    afterEach(restore);

    const typeTerm = (value: string) =>
        fireEvent.change(
            screen.getAllByPlaceholderText('create.enterTerm')[0] as Element,
            { target: { value } }
        );
    const openNew = () => {
        router.params = {};
        studysetResult.data = undefined;
        studysetResult.isSuccess = false;
        renderCreateSet();
    };

    it('shows the dialog while leaving is held', () => {
        const reset = vi.fn();
        const proceed = vi.fn();
        guard.blocker = { state: 'blocked', reset, proceed };
        renderCreateSet();

        expect(
            screen.getByRole('dialog', { name: /unsavedChanges\.title/ })
        ).toBeTruthy();
        fireEvent.click(
            screen.getByRole('button', { name: 'unsavedChanges.stay' })
        );
        expect(reset).toHaveBeenCalledTimes(1);
        fireEvent.click(
            screen.getByRole('button', { name: 'unsavedChanges.leave' })
        );
        expect(proceed).toHaveBeenCalledTimes(1);
    });

    it('a loaded set has no unsaved changes', () => {
        renderCreateSet();
        expect(guard.dirty).toBe(false);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('typing makes a change, typing it back undoes it', () => {
        renderCreateSet();
        typeTerm('mine');
        expect(guard.dirty).toBe(true);
        typeTerm('term a');
        expect(guard.dirty).toBe(false);
    });

    it('a fresh /create form has none until something is typed', () => {
        openNew();
        expect(guard.dirty).toBe(false);
        act(() => captured.header!.onTitleChange({ target: { value: 'New' } }));
        expect(guard.dirty).toBe(true);
    });

    it('a blank card added at /create is a change', () => {
        openNew();
        fireEvent.click(screen.getByRole('button', { name: 'create.addCard' }));
        expect(guard.dirty).toBe(true);
    });

    it('an upload the server attached is not an unsaved change', () => {
        const file = { key: 'k', association: 'term' } as CardFileMetadata;
        renderCreateSet();
        const [first] = loaded.studyset.cards;
        act(() => (uploads.get(first!.cardUUID) as OnFileUploaded)(file, true));
        expect(guard.dirty).toBe(false);
    });

    it('a save after an upload sends the new file (#191)', () => {
        const file = { key: 'k', association: 'term' } as CardFileMetadata;
        renderCreateSet();
        const [first] = loaded.studyset.cards;
        act(() => (uploads.get(first!.cardUUID) as OnFileUploaded)(file, true));
        save();
        const { cards } = lastCall(mutations.update.mutate)[0].updates as {
            cards: Card[];
        };
        expect(cards[0]!.files).toContainEqual(file);
    });

    it.each([
        ['an update', () => renderCreateSet(), mutations.update],
        [
            'a first save at /create',
            () => {
                openNew();
                act(() =>
                    captured.header!.onTitleChange({ target: { value: 'New' } })
                );
            },
            mutations.create,
        ],
    ])('a save allows leaving before it opens the set: %s', (_n, open, m) => {
        open();
        save();
        lastCall(m.mutate)[1].onSuccess();
        expect(guard.allowLeaving).toHaveBeenCalledTimes(1);
        expect(guard.allowLeaving.mock.invocationCallOrder[0]).toBeLessThan(
            router.navigate.mock.invocationCallOrder[0]!
        );
    });
});
