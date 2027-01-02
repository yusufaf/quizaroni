import { Forum } from '@mui/icons-material';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useConfirmDestructiveAction } from 'hooks/useConfirmDestructiveAction';
import { toast } from 'react-toastify';
import { Studyset } from 'shared/types';
import { useAIChatStore } from 'state/stores/aiChat';
import { getApiKey } from 'shared/ai/aiKeyStorage';
import { streamAIChat } from 'shared/ai/aiService';
import {
    loadConversation,
    saveConversation,
    clearConversation,
} from 'shared/ai/aiChatStorage';
import { parseSuggestedCards } from 'shared/ai/suggestedCards';
import { AIChatMode } from 'shared/ai/providers';
import { useGetUser } from 'state/api/usersAPI';
import { AIChatActions, AIChatModes } from './AIChatHeader';
import AIChatMessages from './AIChatMessages';
import AIChatInput from './AIChatInput';
import AIChatSetupBanner from './AIChatSetupBanner';
import SidePanel from '../SidePanel/SidePanel';
import { randomUUID } from 'shared/utilities/uuid';

type Props = {
    selectedStudyset: Studyset;
    side: 'left' | 'right';
};

type SendOptions = {
    mode?: AIChatMode;
};

// Renders the panel itself, not only what's in it: crossing `lg` remounts the
// panel's contents, and an answer in progress and a typed draft must outlive
// that.
const AIChatDrawer = ({ selectedStudyset, side }: Props) => {
    const { t } = useTranslation('ai');
    const { data: { user } = {} } = useGetUser();
    const confirmAction = useConfirmDestructiveAction(
        selectedStudyset.studysetUUID,
        user?.metadata?.confirmDestructiveActions
    );
    const store = useAIChatStore();
    const [draft, setDraft] = useState('');
    const abortControllerRef = useRef<AbortController | null>(null);
    const loadedSetRef = useRef<string | null>(null);
    const savedChatRef = useRef<Promise<void>>(Promise.resolve());
    // The view renders with an empty set while the set loads.
    const isSetLoaded = !!selectedStudyset.studysetUUID;

    // Sync settings from user metadata
    useEffect(() => {
        if (user?.metadata) {
            store.setProvider(user.metadata.aiProvider || null);
            store.setModel(user.metadata.aiModel || null);

            // Check if API key exists
            if (user.metadata.aiProvider && user.userUUID) {
                getApiKey(user.metadata.aiProvider, user.userUUID).then(
                    (key) => {
                        store.setHasApiKey(!!key);
                    }
                );
            }
        }
    }, [user?.metadata?.aiProvider, user?.metadata?.aiModel, user?.userUUID]);

    // Load persisted conversation when the study set changes
    useEffect(() => {
        const studysetUUID = selectedStudyset.studysetUUID;
        loadedSetRef.current = null;
        if (!studysetUUID) return;
        let outdated = false;
        savedChatRef.current = loadConversation(studysetUUID).then(
            (messages) => {
                if (outdated || loadedSetRef.current === studysetUUID) return;
                loadedSetRef.current = studysetUUID;
                store.setMessages(messages);
            }
        );
        return () => {
            outdated = true;
            loadedSetRef.current = null;
        };
    }, [selectedStudyset.studysetUUID]);

    const handleSend = useCallback(
        async (content: string, options: SendOptions = {}) => {
            const mode = options.mode ?? store.mode;
            if (!store.provider || !store.model || !user?.userUUID) return;
            if (abortControllerRef.current) return;

            const controller = new AbortController();
            const { signal } = controller;
            abortControllerRef.current = controller;
            store.setIsStreaming(true);

            const apiKey = await getApiKey(store.provider, user.userUUID);
            if (signal.aborted) return;
            if (!apiKey) {
                abortControllerRef.current = null;
                store.setIsStreaming(false);
                toast.error(t('aiChat.setup.apiKeyNotFound'));
                return;
            }

            // The loaded chat replaces the messages in the store, so a message
            // added before then would be lost.
            await savedChatRef.current;
            if (signal.aborted) return;
            // The store holds one chat, now another set's.
            if (loadedSetRef.current !== selectedStudyset.studysetUUID) {
                abortControllerRef.current = null;
                store.setIsStreaming(false);
                return;
            }

            const newUserMessage = {
                id: randomUUID(),
                role: 'user' as const,
                content,
                timestamp: new Date().toISOString(),
                mode,
            };

            store.addMessage(newUserMessage);
            store.setError(null);

            const allMessages = useAIChatStore.getState().messages;

            await streamAIChat({
                provider: store.provider,
                model: store.model,
                apiKey,
                messages: allMessages,
                studysetUUID: selectedStudyset.studysetUUID,
                studysetContext: {
                    title: selectedStudyset.title,
                    description: selectedStudyset.description,
                    cards: selectedStudyset.cards.map((c) => ({
                        term: c.term,
                        definition: c.definition,
                    })),
                },
                mode,
                onChunk: (chunk) => {
                    if (!signal.aborted) store.appendStreamingContent(chunk);
                },
                onDone: () => {
                    if (signal.aborted) return;
                    abortControllerRef.current = null;
                    const finalContent =
                        useAIChatStore.getState().streamingContent;
                    if (finalContent) {
                        const suggestedCards =
                            mode === 'suggestCards'
                                ? parseSuggestedCards(finalContent)
                                : undefined;
                        store.addMessage({
                            id: randomUUID(),
                            role: 'assistant',
                            content: finalContent,
                            timestamp: new Date().toISOString(),
                            mode,
                            ...(suggestedCards?.length
                                ? { suggestedCards }
                                : {}),
                        });
                    }
                    store.setStreamingContent('');
                    store.setIsStreaming(false);
                    // Persist the updated conversation
                    void saveConversation(
                        selectedStudyset.studysetUUID,
                        useAIChatStore.getState().messages
                    );
                },
                onError: (err) => {
                    if (signal.aborted) return;
                    abortControllerRef.current = null;
                    store.setError(err.message);
                    store.setIsStreaming(false);
                    toast.error(err.message);
                },
                signal,
            });
        },
        [store, user?.userUUID, selectedStudyset, t]
    );

    // Consume programmatic prompts queued from elsewhere (explain a card,
    // generate key concepts, suggest cards, etc.)
    useEffect(() => {
        const queued = store.queuedPrompt;
        if (!queued || store.isStreaming || !isSetLoaded) return;
        store.clearQueuedPrompt();
        store.setMode(queued.mode);
        handleSend(queued.content, { mode: queued.mode });
    }, [store.queuedPrompt, store.isStreaming, isSetLoaded, handleSend]);

    const handleStop = () => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
        store.setIsStreaming(false);
    };

    const handleClear = () =>
        confirmAction({
            title: t('aiChat.messages.clearChat'),
            dialogMessage: t('aiChat.messages.clearChatConfirm'),
            confirmButtonText: t('aiChat.messages.clearChat'),
            onConfirm: () => {
                loadedSetRef.current = selectedStudyset.studysetUUID;
                store.clearQueuedPrompt();
                handleStop();
                store.clearMessages();
                void clearConversation(selectedStudyset.studysetUUID);
            },
        });

    const isReady = store.provider && store.model && store.hasApiKey;

    return (
        <SidePanel
            side={side}
            open={store.isOpen}
            onOpenChange={store.setOpen}
            title={t('aiChat.title')}
            icon={<Forum />}
            closeLabel={t('aiChat.closePanel')}
            actions={
                <AIChatActions
                    onClear={handleClear}
                    onExport={() =>
                        import('shared/ai/exportConversation').then(
                            ({ exportConversation }) =>
                                exportConversation(
                                    selectedStudyset.title,
                                    store.messages
                                )
                        )
                    }
                    canExport={store.messages.length > 0}
                />
            }
        >
            <AIChatModes mode={store.mode} onModeChange={store.setMode} />

            {!isReady ? (
                <AIChatSetupBanner />
            ) : (
                <>
                    <AIChatMessages
                        messages={store.messages}
                        streamingContent={store.streamingContent}
                        isStreaming={store.isStreaming}
                        mode={store.mode}
                        studyset={selectedStudyset}
                        onGenerateKeyConcepts={() =>
                            store.setQueuedPrompt({
                                content:
                                    'Generate the key concepts for this study set.',
                                mode: 'keyConcepts',
                            })
                        }
                        onGenerateCards={() =>
                            store.setQueuedPrompt({
                                content:
                                    'Generate 5 new flashcards similar to these.',
                                mode: 'suggestCards',
                            })
                        }
                    />
                    <AIChatInput
                        value={draft}
                        onChange={setDraft}
                        onSend={(content) => handleSend(content)}
                        onStop={handleStop}
                        isStreaming={store.isStreaming}
                        disabled={!isReady || !isSetLoaded}
                    />
                </>
            )}
        </SidePanel>
    );
};

export default AIChatDrawer;
