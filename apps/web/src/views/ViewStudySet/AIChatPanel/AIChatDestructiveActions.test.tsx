// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { toast } from 'react-toastify';
import {
    DEFAULT_USER_RESPONSE,
    INITIAL_CONFIRM_DIALOG_PROPS,
} from 'shared/constants';
import GlobalConfirmDialog from 'shared/components/GlobalConfirmDialog/GlobalConfirmDialog';
import {
    clearConversation,
    loadConversation,
    saveConversation,
} from 'shared/ai/aiChatStorage';
import { getApiKey, hasApiKey } from 'shared/ai/aiKeyStorage';
import { streamAIChat } from 'shared/ai/aiService';
import { createLightTheme } from 'shared/theme/themes';
import type { Studyset } from 'shared/types';
import { useAIChatStore } from 'state/stores/aiChat';
import { useGlobalStore } from 'state/stores/global';
import AISettingsTab from 'views/Profile/AISettingsTab';
import AIChatDrawer from './AIChatDrawer';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useNavigate: () => vi.fn(),
    useLocation: () => ({ pathname: '/' }),
}));
vi.mock('theme/useTheme', async () => {
    const { createTheme } = await import('@mui/material/styles');
    const muiTheme = createTheme();
    return { useTheme: () => ({ muiTheme }) };
});
vi.mock('react-toastify', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));
// Do not decrypt a credential or fetch models. Exercise the real storage deletion.
vi.mock('shared/ai/aiKeyStorage', async (importOriginal) => ({
    ...(await importOriginal<typeof import('shared/ai/aiKeyStorage')>()),
    getApiKey: vi.fn(async () => null),
}));

vi.mock('shared/ai/aiChatStorage', async (importOriginal) => {
    const original =
        await importOriginal<typeof import('shared/ai/aiChatStorage')>();
    return {
        ...original,
        loadConversation: vi.fn(original.loadConversation),
    };
});

vi.mock('shared/ai/aiService', async (importOriginal) => ({
    ...(await importOriginal<typeof import('shared/ai/aiService')>()),
    streamAIChat: vi.fn(async () => {}),
}));

const studysetUUID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const studyset = { studysetUUID, cards: [] } as unknown as Studyset;
const savedMessages = [
    {
        id: 'm1',
        role: 'user' as const,
        content: 'A saved message',
        timestamp: '2026-01-01T00:00:00Z',
    },
];
const storageKey = 'quizaroni-ai-keys';

const renderActions = (
    setting: boolean | undefined,
    target: 'chat' | 'key',
    selectedStudyset = studyset
) => {
    const user = {
        ...DEFAULT_USER_RESPONSE.user,
        userUUID: 'fake-user',
        metadata: {
            ...DEFAULT_USER_RESPONSE.user.metadata,
            aiProvider: 'openai' as const,
            aiModel: 'gpt-4o-mini',
            confirmDestructiveActions: setting,
        },
    };
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity } },
    });
    client.setQueryData(['user'], { user });
    const tree = (shownSet: Studyset) => (
        <ThemeProvider theme={createLightTheme()}>
            <QueryClientProvider client={client}>
                {target === 'key' ? (
                    <AISettingsTab userData={user} />
                ) : (
                    <AIChatDrawer selectedStudyset={shownSet} side="left" />
                )}
                <GlobalConfirmDialog />
            </QueryClientProvider>
        </ThemeProvider>
    );
    const view = render(tree(selectedStudyset));
    return {
        ...view,
        showSet: (shownSet: Studyset) => view.rerender(tree(shownSet)),
    };
};

const openClearChat = async () => {
    await waitFor(() =>
        expect(useAIChatStore.getState().messages).toEqual(savedMessages)
    );
    fireEvent.click(screen.getByTitle('aiChat.messages.clearChat'));
};

const sendChat = async () => {
    const input = await screen.findByPlaceholderText(
        'aiChat.input.placeholder'
    );
    await act(async () => {
        fireEvent.change(input, { target: { value: 'An outgoing message' } });
        fireEvent.click(screen.getByTitle('aiChat.input.send'));
    });
};

const confirmClearChat = () => {
    fireEvent.click(screen.getByTitle('aiChat.messages.clearChat'));
    fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
            name: 'aiChat.messages.clearChat',
        })
    );
};

const openDeleteKey = async () => {
    const button = await screen.findByRole('button', {
        name: 'aiSettings.deleteKey',
    });
    await act(async () => {
        fireEvent.click(button);
    });
};

const cancel = () =>
    fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));

beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value: vi.fn(),
    });
});

afterAll(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

beforeEach(async () => {
    await clearConversation(studysetUUID);
    useAIChatStore.setState({
        ...useAIChatStore.getInitialState(),
        isOpen: true,
    });
    vi.mocked(getApiKey).mockReset().mockResolvedValue(null);
    vi.mocked(streamAIChat).mockReset().mockResolvedValue(undefined);
    localStorage.setItem(
        storageKey,
        JSON.stringify({ openai: {}, google: {} })
    );
});

afterEach(() => {
    cleanup();
    useGlobalStore
        .getState()
        .setConfirmDialogProps({ ...INITIAL_CONFIRM_DIALOG_PROPS });
    localStorage.removeItem(storageKey);
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

describe('typed draft', () => {
    it('survives closing and reopening the panel', async () => {
        vi.mocked(getApiKey).mockResolvedValue('fake-key');
        renderActions(true, 'chat');
        const input = () =>
            screen.findByPlaceholderText<HTMLTextAreaElement>(
                'aiChat.input.placeholder'
            );
        fireEvent.change(await input(), { target: { value: 'Half a ques' } });

        act(() => useAIChatStore.getState().setOpen(false));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

        act(() => useAIChatStore.getState().setOpen(true));
        expect((await input()).value).toBe('Half a ques');
    });
});

describe('suggested cards', () => {
    it('keep their state after closing and reopening the panel', async () => {
        vi.mocked(getApiKey).mockResolvedValue('fake-key');
        await saveConversation(studysetUUID, [
            {
                ...savedMessages[0]!,
                role: 'assistant',
                suggestedCards: [{ term: 'T', definition: 'D' }],
            },
        ]);
        renderActions(true, 'chat');
        const box = await screen.findByRole<HTMLInputElement>('checkbox');
        fireEvent.click(box);
        expect(box.checked).toBe(false);

        act(() => useAIChatStore.getState().setOpen(false));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        act(() => useAIChatStore.getState().setOpen(true));
        expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(
            false
        );
    });
});

describe('answer in progress', () => {
    it('is finished and saved when the panel closes', async () => {
        vi.mocked(getApiKey).mockResolvedValue('fake-key');
        renderActions(true, 'chat');
        await sendChat();
        await waitFor(() => expect(streamAIChat).toHaveBeenCalledTimes(1));
        const [request] = vi.mocked(streamAIChat).mock.calls[0]!;

        act(() => useAIChatStore.getState().setOpen(false));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(request.signal.aborted).toBe(false);
        await act(async () => {
            request.onChunk('The answer');
            request.onDone();
        });

        await waitFor(async () =>
            expect(
                (await loadConversation(studysetUUID)).map((m) => m.content)
            ).toEqual(['An outgoing message', 'The answer'])
        );
    });
});

describe('message sent before the saved chat loads', () => {
    it('is kept after the saved messages', async () => {
        vi.mocked(getApiKey).mockResolvedValue('fake-key');
        let finishLoad: (messages: typeof savedMessages) => void = () => {};
        vi.mocked(loadConversation).mockImplementationOnce(
            () => new Promise((resolve) => (finishLoad = resolve))
        );
        renderActions(true, 'chat');
        await sendChat();
        await act(async () => finishLoad(savedMessages));

        await waitFor(() => expect(streamAIChat).toHaveBeenCalledTimes(1));
        const expected = ['A saved message', 'An outgoing message'];
        const [request] = vi.mocked(streamAIChat).mock.calls[0]!;
        expect(request.messages.map((m) => m.content)).toEqual(expected);
        expect(
            useAIChatStore.getState().messages.map((m) => m.content)
        ).toEqual(expected);
    });
});

describe('message sent just before switching sets', () => {
    const otherSet = {
        studysetUUID: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        cards: [],
    } as unknown as Studyset;

    afterEach(() => clearConversation(otherSet.studysetUUID));

    it.each(['stays open', 'is remounted'])(
        'is not sent with the other chat when the panel %s',
        async (panel) => {
            vi.mocked(getApiKey).mockResolvedValue('fake-key');
            await saveConversation(otherSet.studysetUUID, savedMessages);
            const { showSet, unmount } = renderActions(true, 'chat');
            await screen.findByPlaceholderText('aiChat.input.placeholder');

            let finishKeyRead: (key: string) => void = () => {};
            vi.mocked(getApiKey).mockImplementationOnce(
                () => new Promise((resolve) => (finishKeyRead = resolve))
            );
            await sendChat();
            if (panel === 'stays open') {
                showSet(otherSet);
            } else {
                unmount();
                renderActions(true, 'chat', otherSet);
            }
            await waitFor(() =>
                expect(useAIChatStore.getState().messages).toEqual(
                    savedMessages
                )
            );
            await act(async () => finishKeyRead('fake-key'));

            await waitFor(() =>
                expect(useAIChatStore.getState().isStreaming).toBe(false)
            );
            expect(streamAIChat).not.toHaveBeenCalled();
            expect(useAIChatStore.getState().messages).toEqual(savedMessages);
        }
    );
});

describe('while the study set loads', () => {
    it('holds a queued prompt and disables the input', async () => {
        vi.mocked(getApiKey).mockResolvedValue('fake-key');
        useAIChatStore
            .getState()
            .setQueuedPrompt({ mode: 'chat', content: 'A queued prompt' });
        renderActions(true, 'chat', {} as Studyset);

        const input = await screen.findByPlaceholderText<HTMLTextAreaElement>(
            'aiChat.input.placeholder'
        );
        expect(input.disabled).toBe(true);
        expect(useAIChatStore.getState().queuedPrompt).not.toBeNull();
        expect(useAIChatStore.getState().isStreaming).toBe(false);
        expect(useAIChatStore.getState().messages).toEqual([]);
    });

    it.each([
        ['keyConcepts', 'aiChat.actions.generateKeyConcepts'],
        ['suggestCards', 'aiChat.actions.generateCards'],
    ] as const)('disables the %s button', async (mode, name) => {
        vi.mocked(getApiKey).mockResolvedValue('fake-key');
        useAIChatStore.getState().setMode(mode);
        renderActions(true, 'chat', {} as Studyset);

        const button = await screen.findByRole<HTMLButtonElement>('button', {
            name,
        });
        expect(button.disabled).toBe(true);
    });
});

describe('clear AI chat', () => {
    it('keeps the saved chat on cancel and deletes it on confirmation', async () => {
        await saveConversation(studysetUUID, savedMessages);
        renderActions(true, 'chat');

        await openClearChat();
        expect(screen.getByRole('dialog')).toBeTruthy();
        cancel();
        expect(await loadConversation(studysetUUID)).toEqual(savedMessages);
        expect(useAIChatStore.getState().messages).toEqual(savedMessages);

        await openClearChat();
        fireEvent.click(
            screen.getByRole('button', { name: 'aiChat.messages.clearChat' })
        );
        await waitFor(async () =>
            expect(await loadConversation(studysetUUID)).toEqual([])
        );
        expect(useAIChatStore.getState().messages).toEqual([]);
    });

    it('discards an outgoing message when the saved key loads after clearing', async () => {
        vi.mocked(getApiKey).mockResolvedValueOnce('fake-key');
        let finishKeyRead!: (value: string) => void;
        vi.mocked(getApiKey).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finishKeyRead = resolve;
                })
        );
        await saveConversation(studysetUUID, savedMessages);
        renderActions(true, 'chat');
        await sendChat();
        expect(getApiKey).toHaveBeenCalledTimes(2);

        confirmClearChat();
        await act(async () => {
            finishKeyRead('fake-key');
        });

        expect(streamAIChat).not.toHaveBeenCalled();
        expect(useAIChatStore.getState().messages).toEqual([]);
        expect(await loadConversation(studysetUUID)).toEqual([]);
    });

    it('discards a late response and a queued prompt after clearing', async () => {
        vi.mocked(getApiKey).mockResolvedValue('fake-key');
        await saveConversation(studysetUUID, savedMessages);
        renderActions(true, 'chat');
        await sendChat();
        await waitFor(() => expect(streamAIChat).toHaveBeenCalledTimes(1));
        const [request] = vi.mocked(streamAIChat).mock.calls[0]!;
        act(() =>
            useAIChatStore.getState().setQueuedPrompt({
                mode: 'chat',
                content: 'A queued prompt',
            })
        );

        confirmClearChat();
        expect(request.signal.aborted).toBe(true);
        await act(async () => {
            request.onChunk('A late response');
            request.onDone();
        });

        expect(streamAIChat).toHaveBeenCalledTimes(1);
        expect(useAIChatStore.getState().queuedPrompt).toBeNull();
        expect(useAIChatStore.getState().messages).toEqual([]);
        expect(await loadConversation(studysetUUID)).toEqual([]);
    });

    it('dismisses the pending clear action when leaving the chat', async () => {
        await saveConversation(studysetUUID, savedMessages);
        const { unmount } = renderActions(true, 'chat');

        await openClearChat();
        expect(useGlobalStore.getState().confirmDialogProps.open).toBe(true);
        unmount();

        expect(useGlobalStore.getState().confirmDialogProps.open).toBe(false);
        expect(await loadConversation(studysetUUID)).toEqual(savedMessages);
    });

    it('clears the saved chat immediately when confirmation is off', async () => {
        await saveConversation(studysetUUID, savedMessages);
        renderActions(false, 'chat');

        await openClearChat();
        expect(useGlobalStore.getState().confirmDialogProps.open).toBe(false);
        await waitFor(async () =>
            expect(await loadConversation(studysetUUID)).toEqual([])
        );
    });
});

describe('delete an AI key', () => {
    it('keeps the key on cancel and reports successful deletion on confirmation', async () => {
        renderActions(undefined, 'key');

        await openDeleteKey();
        expect(screen.getByRole('dialog')).toBeTruthy();
        cancel();
        expect(hasApiKey('openai')).toBe(true);
        expect(toast.success).not.toHaveBeenCalled();

        await openDeleteKey();
        await act(async () => {
            fireEvent.click(
                within(screen.getByRole('dialog')).getByRole('button', {
                    name: 'aiSettings.deleteKey',
                })
            );
        });
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'aiSettings.deleteKeySuccess'
            )
        );
        expect(hasApiKey('openai')).toBe(false);
        expect(hasApiKey('google')).toBe(true);
    });

    it('reports a storage failure and keeps the key available for retry', async () => {
        renderActions(false, 'key');
        const setItem = vi
            .spyOn(Storage.prototype, 'setItem')
            .mockImplementationOnce(() => {
                throw new DOMException(
                    'Storage write failed',
                    'QuotaExceededError'
                );
            });

        await openDeleteKey();
        expect(screen.queryByRole('dialog')).toBeNull();
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith(
                'aiSettings.deleteKeyError'
            )
        );
        expect(hasApiKey('openai')).toBe(true);
        expect(toast.success).not.toHaveBeenCalled();

        setItem.mockRestore();
        await openDeleteKey();
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                'aiSettings.deleteKeySuccess'
            )
        );
        expect(hasApiKey('openai')).toBe(false);
    });
});
