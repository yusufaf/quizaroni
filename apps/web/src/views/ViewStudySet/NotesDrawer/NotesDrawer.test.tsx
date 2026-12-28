// @vitest-environment jsdom
import 'fake-indexeddb/auto';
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
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { settleOfflineSetWrites, useGetStudyset } from 'state/api/studysetsAPI';
import NotesDrawer from './NotesDrawer';
import GlobalConfirmDialog from 'shared/components/GlobalConfirmDialog/GlobalConfirmDialog';

const user = vi.hoisted(() => ({ confirm: undefined as boolean | undefined | null }));
vi.mock('state/api/usersAPI', async (importOriginal) => ({
    ...(await importOriginal<typeof import('state/api/usersAPI')>()),
    useGetUser: () => ({
        data: {
            user: { metadata: { confirmDestructiveActions: user.confirm } },
        },
    }),
}));
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useNavigate: () => vi.fn(),
    useLocation: () => ({ pathname: '/' }),
}));

const toastMock = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));
vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: { index?: number }) =>
            key === 'notesDrawer.card' ? `Card ${options?.index}` : key,
    }),
}));
const muiTheme = createTheme();
vi.mock('theme/useTheme', () => ({ useTheme: () => ({ muiTheme }) }));

const ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-10-01T12:00:00.000Z';
const note = (n: number, text: string, createdAt?: string) => ({
    noteUUID: `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, '0')}`,
    text,
    ...(createdAt && { createdAt }),
});
const studyset = {
    cards: [
        {
            cardUUID: 'cccccccc-cccc-4ccc-8ccc-000000000001',
            term: 'cell',
            definition: 'unit of life',
            categories: [],
            files: [],
            important: false,
            notes: [
                note(1, 'middle', '2026-10-02T00:00:00.000Z'),
                note(2, 'undated'),
                note(3, 'newest', '2026-10-03T00:00:00.000Z'),
                note(4, 'oldest', '2026-10-01T00:00:00.000Z'),
            ],
        },
    ],
    categories: [],
    createdAt: NOW,
    description: '',
    labels: [],
    lastViewed: NOW,
    revision: 1,
    metadata: {
        backgroundColorVisible: false,
        customLabelTerminology: '',
        customTerminology: '',
        labelTerminology: 'Card',
        notesDrawerInitial: 'open',
        notesDrawerPosition: 'right',
        publiclyViewable: false,
        terminology: 'Term/Definition',
        textColorVisible: false,
    } as Record<string, unknown>,
    studysetUUID: ID,
    title: 'Biology',
    username: 'owner',
    userUUID: 'owner-id',
};

const LoadedDrawer = () => {
    const { data } = useGetStudyset({ studysetUUID: ID });
    return data ? <NotesDrawer selectedStudyset={data.studyset} /> : null;
};

const shown = () =>
    screen
        .getAllByText(/^(middle|undated|newest|oldest)$/)
        .map((el) => el.textContent);

const renderWith = (ui: React.ReactNode, client = new QueryClient()) =>
    render(
        <ThemeProvider theme={muiTheme}>
            <QueryClientProvider client={client}>{ui}</QueryClientProvider>
        </ThemeProvider>
    );

const editNote = (index: number, text: string) => {
    fireEvent.click(screen.getAllByLabelText('Edit note')[index]!);
    const field = document.activeElement!;
    fireEvent.change(field, { target: { value: text } });
    fireEvent.blur(field);
};

const deleteNote = (index: number) =>
    fireEvent.click(
        screen.getAllByLabelText('notesDrawer.deleteNote')[index]!
    );

afterEach(async () => {
    await settleOfflineSetWrites();
    vi.unstubAllGlobals();
});

it('keeps the original card number when searching notes', async () => {
    const second = {
        ...studyset.cards[0]!,
        cardUUID: 'cccccccc-cccc-4ccc-8ccc-000000000002',
        term: 'nucleus',
        notes: [note(5, 'contains DNA')],
    };
    const set = { ...studyset, cards: [...studyset.cards, second] };
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ message: 'ok', studyset: set }))
    );
    renderWith(<LoadedDrawer />);

    await screen.findByText('Card 2');
    fireEvent.change(screen.getByLabelText('notesDrawer.searchLabel'), {
        target: { value: 'DNA' },
    });
    expect(screen.queryByText('cell')).toBeNull();
    expect(screen.getByText('nucleus')).toBeTruthy();
    expect(screen.getByText('Card 2')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('notesDrawer.clearSearch'));
    expect(screen.getByText('Card 1')).toBeTruthy();
    expect(screen.getByText('Card 2')).toBeTruthy();
});

describe('NotesDrawer date sort', () => {
    it.each([
        ['notesDrawer.oldestFirst', ['undated', 'oldest', 'middle', 'newest']],
        ['notesDrawer.newestFirst', ['newest', 'middle', 'oldest', 'undated']],
    ])('orders notes by %s', async (option, expected) => {
        let stored = studyset;
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init: RequestInit) => {
                if (url.endsWith('/update-studyset')) {
                    const { updates } = JSON.parse(String(init.body));
                    stored = {
                        ...stored,
                        metadata: { ...stored.metadata, ...updates },
                    };
                }
                return new Response(
                    JSON.stringify({ message: 'ok', studyset: stored })
                );
            })
        );
        renderWith(<LoadedDrawer />);
        fireEvent.click(await screen.findByText('cell'));
        expect(shown()).toEqual(['middle', 'undated', 'newest', 'oldest']);
        fireEvent.click(screen.getByLabelText('notesDrawer.sortNotes'));
        fireEvent.click(await screen.findByText(option));
        await waitFor(() => expect(shown()).toEqual(expected));
    });
});

describe('NotesDrawer note edits', () => {
    // The drawer sends an edit only if it differs from the text on screen.
    it('saves a note changed back while its first edit is still saving', async () => {
        let stored = studyset;
        const sent: string[] = [];
        const pending: (() => void)[] = [];
        const reply = () =>
            new Response(JSON.stringify({ message: 'ok', studyset: stored }));
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init: RequestInit) => {
                if (!url.endsWith('/edit-note')) return Promise.resolve(reply());
                const { noteUUID, text } = JSON.parse(String(init.body));
                sent.push(text);
                return new Promise<Response>((resolve) =>
                    pending.push(() => {
                        stored = {
                            ...stored,
                            revision: stored.revision + 1,
                            cards: stored.cards.map((card) => ({
                                ...card,
                                notes: card.notes.map((n) =>
                                    n.noteUUID === noteUUID ? { ...n, text } : n
                                ),
                            })),
                        };
                        resolve(reply());
                    })
                );
            })
        );
        renderWith(<LoadedDrawer />);
        fireEvent.click(await screen.findByText('cell'));
        editNote(0, 'B');
        await screen.findByText('B');
        editNote(0, 'middle');

        await waitFor(() => expect(pending).toHaveLength(1));
        pending[0]!();
        await waitFor(() => expect(pending).toHaveLength(2));
        pending[1]!();

        expect(sent).toEqual(['B', 'middle']);
        await screen.findByText('middle');
    });
});

describe('NotesDrawer failed note saves', () => {
    const ok = () =>
        new Response(JSON.stringify({ message: 'ok', studyset }));
    const fail = () => new Response('{}', { status: 500 });
    let pending: ((response: Response) => void)[] = [];

    beforeEach(() => {
        pending = [];
        user.confirm = false;
        vi.clearAllMocks();
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) =>
                /\/(create|edit|delete)-note$/.test(url)
                    ? new Promise<Response>((resolve) => pending.push(resolve))
                    : Promise.resolve(ok())
            )
        );
    });

    const openCard = async () => {
        const client = new QueryClient();
        renderWith(
            <>
                <LoadedDrawer />
                <GlobalConfirmDialog />
            </>,
            client
        );
        fireEvent.click(await screen.findByText('cell'));
        return client;
    };

    // Saves are queued, so request n is only sent once the one before it ends.
    const answer = async (n: number, response: Response) => {
        await waitFor(() => expect(pending).toHaveLength(n));
        pending[n - 1]!(response);
    };

    // useCustomMutation toasts from an effect, one timer after the mutation ends.
    const settled = async (client: QueryClient) => {
        await waitFor(() => expect(client.isMutating()).toBe(0));
        await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
    };

    const expectOneError = (message: string) => {
        expect(toastMock.error).toHaveBeenCalledTimes(1);
        expect(toastMock.error).toHaveBeenCalledWith(
            message,
            expect.anything()
        );
    };

    it.each([
        [
            'add',
            () => fireEvent.click(screen.getByText('notesDrawer.addNote')),
            'notesDrawer.addFailed',
        ],
        ['edit', () => editNote(0, 'A'), 'notesDrawer.editFailed'],
        ['delete', () => deleteNote(0), 'notesDrawer.deleteFailed'],
    ])('reports a failed %s once', async (_, change, message) => {
        const client = await openCard();
        change();
        await answer(1, fail());
        await settled(client);
        expectOneError(message);
    });

    it.each([true, undefined, null])(
        'asks before deleting a note when confirmation is %s',
        async (setting) => {
            user.confirm = setting;
            const client = await openCard();

            deleteNote(0);
            expect(screen.getByRole('dialog')).toBeTruthy();
            expect(pending).toHaveLength(0);
            fireEvent.click(
                screen.getByRole('button', { name: 'buttons.cancel' })
            );
            expect(screen.getByText('middle')).toBeTruthy();
            expect(pending).toHaveLength(0);

            deleteNote(0);
            fireEvent.click(
                screen.getByRole('button', { name: 'buttons.delete' })
            );
            await answer(1, ok());
            await settled(client);
        }
    );

    it('reports a failed edit when another note was edited meanwhile', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await screen.findByText('A');
        editNote(1, 'B');
        await answer(1, fail());
        await answer(2, ok());
        await settled(client);
        expect(toastMock.success).toHaveBeenCalledTimes(1);
        expectOneError('notesDrawer.editFailed');
    });

    it('reports a failed delete when another note was deleted meanwhile', async () => {
        const client = await openCard();
        deleteNote(0);
        deleteNote(1);
        await answer(1, fail());
        await answer(2, ok());
        await settled(client);
        expect(toastMock.success).toHaveBeenCalledTimes(1);
        expectOneError('notesDrawer.deleteFailed');
    });

    it('reports a failed delete after its card is collapsed', async () => {
        const client = await openCard();
        deleteNote(0);
        await waitFor(() => expect(pending).toHaveLength(1));
        fireEvent.click(screen.getByText('cell'));
        await waitFor(() =>
            expect(
                screen.queryAllByLabelText('notesDrawer.deleteNote')
            ).toHaveLength(0)
        );
        await answer(1, fail());
        await settled(client);
        expectOneError('notesDrawer.deleteFailed');
    });
});
