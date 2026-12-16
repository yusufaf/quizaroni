// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { DEFAULT_USER_RESPONSE, EMPTY_CARD } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import { toast } from 'react-toastify';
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
vi.mock('hooks/useFileUpload', () => ({
    default: () => ({ uploadFile: vi.fn() }),
}));
vi.mock('components/ScrollToTopFab/ScrollToTopFab', () => ({
    default: () => null,
}));
vi.mock('components/NamedColorsDialog/NamedColorsDialog', () => ({
    default: () => null,
}));
const captured = vi.hoisted(() => ({
    header: undefined as
        | { onTitleChange: (e: { target: { value: string } }) => void }
        | undefined,
    setShowImportModal: undefined as ((open: boolean) => void) | undefined,
    onImportCards: undefined as ((cards: unknown[]) => void) | undefined,
}));
vi.mock('./CreateSetHeader', () => ({
    default: (props: NonNullable<typeof captured.header>) => {
        captured.header = props;
        return null;
    },
}));
vi.mock('./SetModificationButtons', () => ({
    default: (props: { setShowImportModal: (open: boolean) => void }) => {
        captured.setShowImportModal = props.setShowImportModal;
        return null;
    },
}));
vi.mock('./ImportCardsModal/ImportCardsModal', () => ({
    default: (props: { onImportCards: (cards: unknown[]) => void }) => {
        captured.onImportCards = props.onImportCards;
        return null;
    },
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
    isError: false,
}));
studysetResult.data = {
    studyset: { cards, description: '', labels: [], title: 'Set' },
};
const mutations = vi.hoisted(() => ({
    create: { mutate: vi.fn() },
    update: { mutate: vi.fn() },
}));
vi.mock('state/api/studysetsAPI', () => ({
    useGetStudyset: () => studysetResult,
    useCreateStudyset: () => mutations.create,
    useUpdateStudyset: () => mutations.update,
}));

// Counts how often each card's header renders. The header sits directly
// under NewCardInput and is not memoized, so its count is the card's count.
const headerRenders = vi.hoisted(() => new Map<number, number>());
vi.mock('./NewCardInput/NewCardHeader', async (importOriginal) => {
    const actual =
        await importOriginal<typeof import('./NewCardInput/NewCardHeader')>();
    const Counted = (props: React.ComponentProps<typeof actual.default>) => {
        headerRenders.set(
            props.index,
            (headerRenders.get(props.index) ?? 0) + 1
        );
        return <actual.default {...props} />;
    };
    return { default: Counted };
});

const renderCreateSet = () =>
    render(
        <ThemeProvider theme={muiTheme}>
            <CreateSet />
        </ThemeProvider>
    );

const terms = () =>
    screen
        .getAllByPlaceholderText('create.enterTerm')
        .map((el) => (el as HTMLTextAreaElement).value);

describe('CreateSet card editor', () => {
    beforeEach(() => {
        headerRenders.clear();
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
        const before = new Map(headerRenders);

        const [firstTerm] = screen.getAllByPlaceholderText('create.enterTerm');
        fireEvent.change(firstTerm as Element, {
            target: { value: 'edited' },
        });

        expect(terms()).toEqual(['edited', 'term b', 'term c']);
        expect(headerRenders.get(0)).toBeGreaterThan(before.get(0) ?? 0);
        expect(headerRenders.get(1)).toBe(before.get(1));
        expect(headerRenders.get(2)).toBe(before.get(2));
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

    it('gives re-imported cards fresh UUIDs so keys never collide', () => {
        const consoleError = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined);
        renderCreateSet();
        act(() => captured.setShowImportModal?.(true));
        act(() => captured.onImportCards?.(cards.map((card) => ({ ...card }))));

        expect(terms()).toHaveLength(6);
        const keyWarnings = consoleError.mock.calls.filter((args) =>
            String(args[0]).includes('same key')
        );
        expect(keyWarnings).toEqual([]);
        consoleError.mockRestore();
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
            'errors.createFailed',
            expect.anything()
        );
        expect(router.navigate).not.toHaveBeenCalled();

        save();
        expect(lastCall(mutations.create.mutate)[0].studysetUUID).toBe(
            first.studysetUUID
        );
    });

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
