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
import { useNoteEdits } from 'state/stores/noteEdits';
import NotesDrawer from './NotesDrawer';
import GlobalConfirmDialog from 'shared/components/GlobalConfirmDialog/GlobalConfirmDialog';

const user = vi.hoisted(() => ({
    confirm: undefined as boolean | undefined | null,
}));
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
// Which rows rendered: the term is the first text of a row.
const rendered = vi.hoisted(() => ({ terms: [] as React.ReactNode[] }));
vi.mock('./styles', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./styles')>()),
    CardPreviewText: ({
        variant,
        children,
    }: {
        variant: string;
        children: React.ReactNode;
    }) => {
        if (variant === 'body2') rendered.terms.push(children);
        return <p>{children}</p>;
    },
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
    return data ? (
        <NotesDrawer
            selectedStudyset={data.studyset}
            open
            onOpenChange={() => {}}
        />
    ) : null;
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
    fireEvent.click(screen.getAllByLabelText('notesDrawer.deleteNote')[index]!);

beforeEach(() => {
    useNoteEdits.setState(useNoteEdits.getInitialState(), true);
});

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
                if (!url.endsWith('/edit-note'))
                    return Promise.resolve(reply());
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

    it("opens the field with the note's current text", async () => {
        let stored = studyset;
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                Response.json({ message: 'ok', studyset: stored })
            )
        );
        const client = new QueryClient();
        renderWith(<LoadedDrawer />, client);
        fireEvent.click(await screen.findByText('cell'));
        await screen.findByText('middle');

        // Changed on another device.
        stored = {
            ...studyset,
            revision: studyset.revision + 1,
            cards: studyset.cards.map((card) => ({
                ...card,
                notes: card.notes.map((n, i) =>
                    i === 0 ? { ...n, text: 'changed' } : n
                ),
            })),
        };
        await act(() => client.refetchQueries({ queryKey: ['studysets', ID] }));
        await screen.findByText('changed');
        fireEvent.click(screen.getAllByLabelText('Edit note')[0]!);
        expect((document.activeElement as HTMLTextAreaElement).value).toBe(
            'changed'
        );
    });
});

describe('NotesDrawer failed note saves', () => {
    const ok = () => new Response(JSON.stringify({ message: 'ok', studyset }));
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
            const [, init] = vi
                .mocked(fetch)
                .mock.calls.find(([url]) =>
                    String(url).endsWith('/delete-note')
                )!;
            expect(JSON.parse(String(init?.body))).toMatchObject({
                studysetUUID: ID,
            });
            await settled(client);
        }
    );

    it('saves a note once and keeps the field closed when Save note is clicked beside its icon', async () => {
        const sent: string[] = [];
        const stored = studyset;
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init: RequestInit) => {
                if (url.endsWith('/edit-note')) {
                    sent.push(JSON.parse(String(init.body)).text);
                }
                return Response.json({ message: 'ok', studyset: stored });
            })
        );
        renderWith(<LoadedDrawer />);
        fireEvent.click(await screen.findByText('cell'));
        await screen.findByText('middle');
        fireEvent.click(screen.getAllByLabelText('Edit note')[0]!);
        const field = document.activeElement!;
        fireEvent.change(field, { target: { value: 'edited' } });

        // The press must not take focus from the field (false: prevented), or
        // the blur would close it and the click would open it again.
        const save = screen.getAllByLabelText('Save note')[0]!;
        expect(fireEvent.mouseDown(save)).toBe(false);
        fireEvent.click(save);

        await waitFor(() => expect(sent).toEqual(['edited']));
        expect(screen.queryByLabelText('Save note')).toBeNull();
        expect(screen.getAllByLabelText('Edit note')).toHaveLength(4);
        expect(sent).toEqual(['edited']);
    });

    it('saves the note and closes the field when Save note is clicked without a mouse press', async () => {
        const sent: string[] = [];
        const stored = studyset;
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init: RequestInit) => {
                if (url.endsWith('/edit-note')) {
                    sent.push(JSON.parse(String(init.body)).text);
                }
                return Response.json({ message: 'ok', studyset: stored });
            })
        );
        renderWith(<LoadedDrawer />);
        fireEvent.click(await screen.findByText('cell'));
        await screen.findByText('middle');
        fireEvent.click(screen.getAllByLabelText('Edit note')[0]!);
        const field = document.activeElement!;
        fireEvent.change(field, { target: { value: 'typed' } });

        fireEvent.click(screen.getAllByLabelText('Save note')[0]!);

        await waitFor(() => expect(sent).toEqual(['typed']));
        expect(screen.queryByLabelText('Save note')).toBeNull();
        expect(screen.getAllByLabelText('Edit note')).toHaveLength(4);
    });

    it('opens the field on the first click after an abandoned press on Save note', async () => {
        await openCard();
        fireEvent.click(screen.getAllByLabelText('Edit note')[0]!);
        const field = document.activeElement!;

        // Pressed, released elsewhere, then the field loses focus: no click.
        fireEvent.mouseDown(screen.getAllByLabelText('Save note')[0]!);
        fireEvent.blur(field);
        await waitFor(() =>
            expect(screen.queryByLabelText('Save note')).toBeNull()
        );

        fireEvent.click(screen.getAllByLabelText('Edit note')[0]!);
        expect(screen.getAllByLabelText('Save note')).toHaveLength(1);
    });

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

    const openField = (index: number) => {
        fireEvent.click(screen.getAllByLabelText('Edit note')[index]!);
        return document.activeElement as HTMLTextAreaElement;
    };

    const type = (field: HTMLElement, text: string) =>
        fireEvent.change(field, { target: { value: text } });

    const sentTexts = () =>
        vi
            .mocked(fetch)
            .mock.calls.filter(([url]) => String(url).endsWith('/edit-note'))
            .map(([, init]) => JSON.parse(String(init?.body)).text);

    // The server's answer once it has saved these texts, by note index.
    const saved = (texts: Record<number, string>) =>
        Response.json({
            message: 'ok',
            studyset: {
                ...studyset,
                revision: studyset.revision + 1,
                cards: studyset.cards.map((card) => ({
                    ...card,
                    notes: card.notes.map((n, i) => ({
                        ...n,
                        text: texts[i] ?? n.text,
                    })),
                })),
            },
        });

    const markers = () => screen.queryAllByText('notesDrawer.notSaved');
    const savedLines = () => screen.queryAllByText(/notesDrawer\.savedText/);

    const failThenChangeElsewhere = async (text: string) => {
        const client = await openCard();
        editNote(0, 'typed');
        await answer(1, fail());
        await settled(client);
        await waitFor(() => expect(client.isFetching()).toBe(0));
        const changed = await saved({ 0: text }).json();
        await act(async () => {
            client.setQueryData(['studysets', ID], changed);
            await new Promise((resolve) => setTimeout(resolve, 20));
        });
        return client;
    };

    it('shows the text of a failed edit and saves it again', async () => {
        const client = await openCard();
        editNote(0, 'typed');
        await answer(1, fail());
        await settled(client);
        expect(screen.getByText('typed')).toBeTruthy();
        expect(screen.queryByText('middle')).toBeNull();
        expect(markers()).toHaveLength(1);
        expect(screen.getByText('notesDrawer.savedText middle')).toBeTruthy();

        const field = openField(0);
        expect(field.value).toBe('typed');
        fireEvent.blur(field);
        await answer(2, saved({ 0: 'typed' }));
        await settled(client);
        expect(sentTexts()).toEqual(['typed', 'typed']);
        expect(screen.getByText('typed')).toBeTruthy();
        expect(markers()).toHaveLength(0);
    });

    it('shows the saved text when the note was changed elsewhere', async () => {
        const client = await failThenChangeElsewhere('better');
        await screen.findByText('notesDrawer.savedText better');
        expect(screen.getByText('typed')).toBeTruthy();
        expect(markers()).toHaveLength(1);

        const field = openField(0);
        expect(field.value).toBe('typed');
        expect(savedLines()).toHaveLength(1);
        fireEvent.blur(field);
        await answer(2, saved({ 0: 'typed' }));
        await settled(client);
        expect(sentTexts()).toEqual(['typed', 'typed']);
        expect(markers()).toHaveLength(0);
        expect(savedLines()).toHaveLength(0);
    });

    it('shows no saved text when the saved note is empty', async () => {
        await failThenChangeElsewhere('');
        expect(markers()).toHaveLength(1);
        expect(savedLines()).toHaveLength(0);
    });

    it('keeps the text of a failed edit when another note was edited meanwhile', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await screen.findByText('A');
        editNote(1, 'B');
        await answer(1, fail());
        await answer(2, saved({ 1: 'B' }));
        await settled(client);
        expect(screen.getByText('A')).toBeTruthy();
        expect(screen.getByText('B')).toBeTruthy();
        expect(markers()).toHaveLength(1);
        expect(openField(0).value).toBe('A');
    });

    it('leaves the field of another note alone when an edit fails', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await screen.findByText('A');
        const field = openField(1);
        type(field, 'typing');
        await answer(1, fail());
        await settled(client);
        expect(document.activeElement).toBe(field);
        expect(field.value).toBe('typing');
    });

    it('sends nothing for an untouched field whose note changed elsewhere (#922)', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await screen.findByText('A');
        const field = openField(1);
        await answer(1, saved({ 0: 'A', 1: 'better' }));
        await settled(client);

        fireEvent.blur(field);
        await settled(client);
        expect(sentTexts()).toEqual(['A']);
        expect(screen.getByText('better')).toBeTruthy();
    });

    it('saves typed text even if the note changed elsewhere meanwhile', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await screen.findByText('A');
        const field = openField(1);
        type(field, 'typed');
        await answer(1, saved({ 0: 'A', 1: 'better' }));
        await settled(client);

        fireEvent.blur(field);
        await answer(2, saved({ 0: 'A', 1: 'typed' }));
        await settled(client);
        expect(sentTexts()).toEqual(['A', 'typed']);
    });

    it('keeps the text of an edit that fails after its card is collapsed', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await waitFor(() => expect(pending).toHaveLength(1));
        fireEvent.click(screen.getByText('cell'));
        await waitFor(() =>
            expect(screen.queryAllByLabelText('Edit note')).toHaveLength(0)
        );
        await answer(1, fail());
        await settled(client);
        fireEvent.click(screen.getByText('cell'));
        expect(await screen.findByText('A')).toBeTruthy();
        expect(markers()).toHaveLength(1);
        expect(openField(0).value).toBe('A');
    });

    it('keeps newer text being typed when an edit fails', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await screen.findByText('A');
        const field = openField(0);
        type(field, 'A2');
        await answer(1, fail());
        await settled(client);
        expect(document.activeElement).toBe(field);
        expect(field.value).toBe('A2');
        fireEvent.blur(field);
        await answer(2, saved({ 0: 'A2' }));
        await settled(client);
        expect(sentTexts()).toEqual(['A', 'A2']);
    });

    it('keeps a newer edit already sent when an older one fails', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await screen.findByText('A');
        editNote(0, 'B');
        await answer(1, fail());
        await answer(2, saved({ 0: 'B' }));
        await settled(client);
        expect(screen.getByText('B')).toBeTruthy();
        expect(markers()).toHaveLength(0);
    });

    it('saves a failed edit again while another note is still saving', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await screen.findByText('A');
        editNote(1, 'B');
        await answer(1, fail());
        await waitFor(() => expect(markers()).toHaveLength(1));
        // The set still holds the failed text here, so it isn't a saved one.
        expect(savedLines()).toHaveLength(0);
        fireEvent.blur(openField(0));
        await answer(2, saved({ 1: 'B' }));
        await answer(3, saved({ 0: 'A', 1: 'B' }));
        await settled(client);
        expect(sentTexts()).toEqual(['A', 'B', 'A']);
        expect(markers()).toHaveLength(0);
    });

    it('forgets a failed edit when the old text is typed back', async () => {
        const client = await openCard();
        editNote(0, 'A');
        await answer(1, fail());
        await settled(client);
        editNote(0, 'middle');
        await settled(client);
        expect(sentTexts()).toEqual(['A']);
        expect(screen.getByText('middle')).toBeTruthy();
        expect(markers()).toHaveLength(0);
    });

    it('keeps the text of an edit that fails after the page is left', async () => {
        const client = new QueryClient();
        const { unmount } = renderWith(<LoadedDrawer />, client);
        fireEvent.click(await screen.findByText('cell'));
        editNote(0, 'A');
        await waitFor(() => expect(pending).toHaveLength(1));
        unmount();
        await answer(1, fail());
        await settled(client);
        renderWith(<LoadedDrawer />, client);
        fireEvent.click(await screen.findByText('cell'));
        expect(await screen.findByText('A')).toBeTruthy();
        expect(markers()).toHaveLength(1);
    });
});

describe('NotesDrawer rows', () => {
    const cards = Array.from({ length: 6 }, (_, i) => ({
        ...studyset.cards[0]!,
        cardUUID: `cccccccc-cccc-4ccc-8ccc-${String(i + 1).padStart(12, '0')}`,
        term: `term ${i + 1}`,
        notes: [],
    }));
    const openDrawer = async (set: object) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ message: 'ok', studyset: set }))
        );
        const client = new QueryClient();
        renderWith(<LoadedDrawer />, client);
        await screen.findByText('term 1');
        const setCards = (next: object[]) =>
            act(async () => {
                client.setQueryData(['studysets', ID], {
                    message: 'ok',
                    studyset: { ...set, cards: next },
                });
                await new Promise((resolve) => setTimeout(resolve, 20));
            });
        rendered.terms = [];
        return setCards;
    };
    const rows = () =>
        screen
            .getAllByRole('heading', { level: 3 })
            .map((heading) => heading.textContent);

    it('starring a card renders only its row', async () => {
        const setCards = await openDrawer({ ...studyset, cards });
        await setCards(
            cards.map((card, i) =>
                i === 2 ? { ...card, important: true } : card
            )
        );
        expect(new Set(rendered.terms)).toEqual(new Set(['term 3']));
    });

    it('moving a card renumbers the rows without rendering them', async () => {
        const setCards = await openDrawer({ ...studyset, cards });
        await setCards([...cards.slice(1), cards[0]!]);
        expect(
            screen.getAllByText(/^term \d$/).map((el) => el.textContent)
        ).toEqual(['term 2', 'term 3', 'term 4', 'term 5', 'term 6', 'term 1']);
        expect(rows()).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Card ${n}`));
        expect(rendered.terms).toEqual([]);
    });

    it('has a row for every card of a large set (#618)', async () => {
        const many = Array.from({ length: 1300 }, (_, i) => ({
            ...cards[0]!,
            cardUUID: `cccccccc-cccc-4ccc-8ccc-${String(i).padStart(12, '0')}`,
            term: `term ${i + 1}`,
        }));
        await openDrawer({ ...studyset, cards: many });
        await waitFor(
            () => expect(document.querySelectorAll('h3').length).toBe(1300),
            { timeout: 15_000 }
        );
        expect(document.querySelectorAll('h3')[1299]!.textContent).toBe(
            'Card 1300'
        );
    }, 20_000);
});
