// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { settleOfflineSetWrites, useGetStudyset } from 'state/api/studysetsAPI';
import NotesDrawer from './NotesDrawer';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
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

const renderWith = (ui: React.ReactNode) =>
    render(
        <ThemeProvider theme={muiTheme}>
            <QueryClientProvider client={new QueryClient()}>
                {ui}
            </QueryClientProvider>
        </ThemeProvider>
    );

afterEach(async () => {
    await settleOfflineSetWrites();
    vi.unstubAllGlobals();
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
        const editFirstNote = (text: string) => {
            fireEvent.click(screen.getAllByLabelText('Edit note')[0]!);
            const field = document.activeElement!;
            fireEvent.change(field, { target: { value: text } });
            fireEvent.blur(field);
        };

        renderWith(<LoadedDrawer />);
        fireEvent.click(await screen.findByText('cell'));
        editFirstNote('B');
        await screen.findByText('B');
        editFirstNote('middle');

        await waitFor(() => expect(pending).toHaveLength(1));
        pending[0]!();
        await waitFor(() => expect(pending).toHaveLength(2));
        pending[1]!();

        expect(sent).toEqual(['B', 'middle']);
        await screen.findByText('middle');
    });
});
