import {
    useInfiniteQuery,
    useMutation,
    useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { useSession } from 'shared/auth/session/SessionProvider';
import {
    ClassStreamResponseSchema,
    StreamCommentResponseSchema,
    StreamPolicyResponseSchema,
    StreamPostEventSchema,
    StreamPostResponseSchema,
} from 'shared/schemas';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';
import { useClassStreamEnabled } from './teacherAPI';

// The class stream (#281), behind the instance's QZ_STREAM flag.

export type ClassStreamPage = z.infer<
    typeof ClassStreamResponseSchema
>['stream'];
export type StreamPost = ClassStreamPage['posts'][number];
export type StreamComment = StreamPost['comments'][number];
export type StreamPolicy = ClassStreamPage['policy'];
export type StreamPostEvent = z.infer<typeof StreamPostEventSchema>;

// Under the per-account classes prefix, so class-wide refreshes include it.
export const streamKey = (userId: string | null, classId: string) => [
    'classes',
    userId,
    'stream',
    classId,
];

const LIVE_DEBOUNCE_MS = 250;
const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 30_000;

const useUserId = () => useSession().user?.id ?? null;

const streamUrl = (classId: string) =>
    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/stream`;

export const useClassStream = (classId: string) => {
    const userId = useUserId();
    const enabled = useClassStreamEnabled();
    return useInfiniteQuery({
        queryKey: streamKey(userId, classId),
        queryFn: async ({ pageParam }) => {
            const url = streamUrl(classId);
            const data = await fetchJson(
                pageParam === undefined ? url : `${url}?before=${pageParam}`,
                { credentials: 'same-origin' }
            );
            return validate({
                schema: ClassStreamResponseSchema,
                data,
                type: 'response',
                context: 'ClassStream',
                reThrow: true,
            }).stream;
        },
        initialPageParam: undefined as number | undefined,
        getNextPageParam: (page) => page.nextBefore ?? undefined,
        enabled,
        retry: false,
        // Pin and policy changes made while the tab was closed are never
        // replayed, so coming back always refetches.
        staleTime: 0,
        refetchOnMount: 'always',
    });
};

const useStreamMutation = <TVars, TResult>(
    classId: string,
    post: (vars: TVars) => Promise<TResult>
) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: post,
        onSuccess: () =>
            queryClient.invalidateQueries({
                queryKey: streamKey(userId, classId),
            }),
    });
};

const postJson = async (url: string, body: unknown) =>
    fetchJson(url, {
        ...(await getCommonPostRequestProps()),
        body: JSON.stringify(body),
    });

export const useCreateStreamPost = (classId: string) =>
    useStreamMutation(
        classId,
        async (body: string) =>
            validate({
                schema: StreamPostResponseSchema,
                data: await postJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/stream/posts`,
                    { body }
                ),
                type: 'response',
                context: 'CreateStreamPost',
                reThrow: true,
            }).post
    );

export const useCreateStreamComment = (classId: string) =>
    useStreamMutation(
        classId,
        async ({ postId, body }: { postId: number; body: string }) =>
            validate({
                schema: StreamCommentResponseSchema,
                data: await postJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/stream/posts/${postId}/comments`,
                    { body }
                ),
                type: 'response',
                context: 'CreateStreamComment',
                reThrow: true,
            }).comment
    );

export const useSetStreamPin = (classId: string) =>
    useStreamMutation(
        classId,
        async ({ postId, pinned }: { postId: number; pinned: boolean }) =>
            postJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/stream/posts/${postId}/pin`,
                { pinned }
            )
    );

export const useSetStreamPolicy = (classId: string) =>
    useStreamMutation(
        classId,
        async (policy: StreamPolicy) =>
            validate({
                schema: StreamPolicyResponseSchema,
                data: await postJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/stream/policy`,
                    { policy }
                ),
                type: 'response',
                context: 'SetStreamPolicy',
                reThrow: true,
            }).policy
    );

const parsePostEvent = (data: string): StreamPostEvent | null => {
    try {
        const parsed = StreamPostEventSchema.safeParse(JSON.parse(data));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
};

/**
 * Keeps the stream query fresh while the tab is open: each live event
 * refetches it (debounced), and others' new posts go to onPosts. Starts once
 * a cursor is known and keeps that connection for the life of the
 * component; pass the cursor only from a fetch made after mount.
 */
export const useClassStreamLive = (
    classId: string,
    cursor: number | undefined,
    onPosts: (events: StreamPostEvent[]) => void
) => {
    const userId = useUserId();
    const queryClient = useQueryClient();
    const onPostsRef = useRef(onPosts);
    const cursorRef = useRef(cursor);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        onPostsRef.current = onPosts;
    });

    useEffect(() => {
        cursorRef.current = cursor;
        if (cursor !== undefined) setReady(true);
    }, [cursor]);

    useEffect(() => {
        if (!ready) return undefined;
        let lastId = cursorRef.current;
        if (lastId === undefined) return undefined;
        const key = streamKey(userId, classId);
        let source: EventSource | null = null;
        let disposed = false;
        // Set once the server says the stream is gone for this user.
        let stopped = false;
        let opened = false;
        let backoff = RECONNECT_MIN_MS;
        let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
        let flushTimer: ReturnType<typeof setTimeout> | undefined;
        let queued: StreamPostEvent[] = [];

        const flush = () => {
            flushTimer = undefined;
            const events = queued;
            queued = [];
            void queryClient.invalidateQueries({ queryKey: key });
            if (events.length > 0) onPostsRef.current(events);
        };
        const schedule = () => {
            flushTimer ??= setTimeout(flush, LIVE_DEBOUNCE_MS);
        };
        // Pin and policy events carry no id; their lastEventId is ''.
        const track = (event: MessageEvent) => {
            if (event.lastEventId !== '') {
                const id = Number(event.lastEventId);
                if (Number.isSafeInteger(id)) lastId = id;
            }
        };

        // EventSource hides the status of a refused reconnect, so ask the
        // page route: signed out, removed or flag off means stop for good.
        const probe = async () => {
            let status = 0;
            try {
                status = (
                    await fetch(streamUrl(classId), {
                        credentials: 'same-origin',
                    })
                ).status;
            } catch {
                // Offline or the server is restarting: retry.
            }
            if (disposed) return;
            if (status === 401 || status === 403 || status === 404) {
                stopped = true;
                void queryClient.invalidateQueries({ queryKey: key });
                return;
            }
            reconnectTimer = setTimeout(() => {
                reconnectTimer = undefined;
                connect();
            }, backoff);
            backoff = Math.min(backoff * 2, RECONNECT_MAX_MS);
        };

        const connect = () => {
            if (disposed || stopped || document.hidden) return;
            const es = new EventSource(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/stream/events?after=${lastId}`
            );
            source = es;
            es.addEventListener('open', () => {
                backoff = RECONNECT_MIN_MS;
                // Catches pin and policy changes made while disconnected.
                if (opened) schedule();
                opened = true;
            });
            es.addEventListener('post', (event) => {
                track(event);
                const post = parsePostEvent(event.data);
                if (post && post.authorId !== userId) queued.push(post);
                schedule();
            });
            for (const name of ['pin', 'policy', 'reset']) {
                es.addEventListener(name, (event) => {
                    track(event as MessageEvent);
                    schedule();
                });
            }
            // The browser retries a dropped connection by itself; CLOSED
            // means it gave up, as it does on a proxy's 502 during a restart.
            es.addEventListener('error', () => {
                if (es.readyState !== EventSource.CLOSED) return;
                es.close();
                if (source === es) source = null;
                void probe();
            });
        };

        // Each open stream holds a connection, and plain-HTTP self-hosts get
        // only 6 per host, so a hidden tab lets go of its stream.
        const onVisibility = () => {
            if (document.hidden) {
                source?.close();
                source = null;
                clearTimeout(reconnectTimer);
                reconnectTimer = undefined;
                clearTimeout(flushTimer);
                flushTimer = undefined;
            } else if (!source && reconnectTimer === undefined) {
                // Refetch once open: events while hidden were missed, and
                // the first connect may have been skipped while hidden.
                opened = true;
                connect();
            }
        };

        connect();
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            disposed = true;
            source?.close();
            clearTimeout(reconnectTimer);
            clearTimeout(flushTimer);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [classId, ready, userId, queryClient]);
};
