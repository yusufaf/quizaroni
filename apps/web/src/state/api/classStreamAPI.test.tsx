// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
    type ClassStreamPage,
    streamKey,
    useClassStream,
    useClassStreamLive,
    useCreateStreamPost,
} from './classStreamAPI';

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'u1' }, isAuthenticated: true }),
}));

vi.mock('./teacherAPI', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./teacherAPI')>()),
    useClassStreamEnabled: () => true,
}));

const respond = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const page = (over: Partial<ClassStreamPage> = {}): ClassStreamPage => ({
    policy: 'all',
    canPost: true,
    canComment: true,
    canModerate: false,
    pinned: [],
    posts: [],
    nextBefore: null,
    cursor: 0,
    ...over,
});

const makeClient = () =>
    new QueryClient({
        defaultOptions: {
            queries: { staleTime: 5 * 60_000 },
            mutations: { retry: false },
        },
    });

const renderWith = <T, P>(
    hook: (props: P) => T,
    o: { client?: QueryClient; initialProps?: P } = {}
) => {
    const client = o.client ?? makeClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return {
        client,
        ...renderHook(hook, { wrapper, initialProps: o.initialProps }),
    };
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('useClassStream', () => {
    it('reads the first page, then older pages with before', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValueOnce(
                respond(200, { stream: page({ nextBefore: 7, cursor: 9 }) })
            )
            .mockResolvedValueOnce(respond(200, { stream: page() }));
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWith(() => useClassStream('c 1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c%201/stream');
        expect(result.current.hasNextPage).toBe(true);
        await act(() => result.current.fetchNextPage());
        expect(fetch.mock.calls[1]![0]).toBe(
            '/api/classes/c%201/stream?before=7'
        );
        await waitFor(() => expect(result.current.hasNextPage).toBe(false));
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('refetches on remount even within the stale time', async () => {
        const fetch = vi.fn(async () => respond(200, { stream: page() }));
        vi.stubGlobal('fetch', fetch);
        const client = makeClient();
        const first = renderWith(() => useClassStream('c1'), { client });
        await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
        first.unmount();
        renderWith(() => useClassStream('c1'), { client });
        await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    });
});

describe('useCreateStreamPost', () => {
    it('posts the body and refreshes the stream', async () => {
        const post = {
            id: 1,
            authorId: 'u1',
            authorName: 'Ada',
            authorRole: 'student',
            body: 'hi',
            createdAt: '2026-12-01T10:00:00.000Z',
            kind: 'post',
            pinnedAt: null,
            comments: [],
        };
        const fetch = vi.fn().mockResolvedValue(respond(201, { post }));
        vi.stubGlobal('fetch', fetch);
        const { result, client } = renderWith(() => useCreateStreamPost('c1'));
        const invalidate = vi.spyOn(client, 'invalidateQueries');
        await act(() => result.current.mutateAsync('hi'));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/stream/posts');
        expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
            body: 'hi',
        });
        expect(invalidate).toHaveBeenCalledWith({
            queryKey: streamKey('u1', 'c1'),
        });
    });
});

type Listener = (event: MessageEvent) => void;

class FakeEventSource {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    static instances: FakeEventSource[] = [];
    readyState = FakeEventSource.CONNECTING;
    listeners = new Map<string, Listener[]>();
    constructor(public url: string) {
        FakeEventSource.instances.push(this);
    }
    addEventListener(name: string, listener: Listener) {
        this.listeners.set(name, [
            ...(this.listeners.get(name) ?? []),
            listener,
        ]);
    }
    close() {
        this.readyState = FakeEventSource.CLOSED;
    }
    emit(name: string, o: { data?: string; lastEventId?: string } = {}) {
        if (name === 'open') this.readyState = FakeEventSource.OPEN;
        const event = new MessageEvent(name, {
            data: o.data ?? '',
            lastEventId: o.lastEventId ?? '',
        });
        for (const listener of this.listeners.get(name) ?? []) {
            listener(event);
        }
    }
    fail() {
        this.readyState = FakeEventSource.CLOSED;
        this.emit('error');
    }
}

const sources = () => FakeEventSource.instances;
const latest = () => sources()[sources().length - 1]!;

const postEvent = (id: number, authorId = 'u2') => ({
    data: JSON.stringify({
        id,
        postId: id,
        kind: 'post',
        authorId,
        authorName: 'Bea',
    }),
    lastEventId: String(id),
});

let hidden = false;

describe('useClassStreamLive', () => {
    beforeEach(() => {
        FakeEventSource.instances = [];
        vi.stubGlobal('EventSource', FakeEventSource);
        vi.useFakeTimers();
        hidden = false;
        Object.defineProperty(document, 'hidden', {
            configurable: true,
            get: () => hidden,
        });
    });

    const renderLive = (...args: [number | undefined] | []) => {
        const cursor = args.length === 0 ? 5 : args[0];
        const onPosts = vi.fn();
        const rendered = renderWith(
            ({ cursor: c }: { cursor: number | undefined }) =>
                useClassStreamLive('c1', c, onPosts),
            { initialProps: { cursor } }
        );
        const invalidate = vi.spyOn(rendered.client, 'invalidateQueries');
        return { ...rendered, onPosts, invalidate };
    };

    it('connects from the cursor once it is known', () => {
        const { rerender } = renderLive(undefined);
        expect(sources()).toHaveLength(0);
        rerender({ cursor: 5 });
        expect(sources()).toHaveLength(1);
        expect(latest().url).toBe('/api/classes/c1/stream/events?after=5');
    });

    it("hands others' posts to onPosts once, after the debounce", () => {
        const { onPosts, invalidate } = renderLive();
        act(() => {
            latest().emit('post', postEvent(6));
            latest().emit('post', postEvent(7, 'u1'));
        });
        expect(onPosts).not.toHaveBeenCalled();
        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(onPosts).toHaveBeenCalledTimes(1);
        expect(onPosts.mock.calls[0]![0]).toEqual([
            expect.objectContaining({ id: 6, authorId: 'u2' }),
        ]);
        expect(invalidate).toHaveBeenCalledWith({
            queryKey: streamKey('u1', 'c1'),
        });
    });

    it('refreshes on a policy change without announcing anything', () => {
        const { onPosts, invalidate } = renderLive();
        act(() => {
            latest().emit('policy', { data: '{"policy":"teacher_only"}' });
            vi.advanceTimersByTime(300);
        });
        expect(invalidate).toHaveBeenCalledTimes(1);
        expect(onPosts).not.toHaveBeenCalled();
    });

    it('reconnects from the last id when the probe says try again', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => respond(502, {}))
        );
        renderLive();
        act(() => latest().emit('post', postEvent(8)));
        await act(async () => latest().fail());
        await act(async () => vi.advanceTimersByTime(1000));
        expect(sources()).toHaveLength(2);
        expect(latest().url).toBe('/api/classes/c1/stream/events?after=8');
    });

    it('stops for good when the probe says the stream is gone', async () => {
        const fetch = vi.fn(async () => respond(404, {}));
        vi.stubGlobal('fetch', fetch);
        const { invalidate } = renderLive();
        await act(async () => latest().fail());
        await act(async () => vi.advanceTimersByTime(60_000));
        expect(fetch).toHaveBeenCalledWith('/api/classes/c1/stream', {
            credentials: 'same-origin',
        });
        expect(sources()).toHaveLength(1);
        expect(invalidate).toHaveBeenCalled();
    });

    it('ignores the empty id of pin and policy events', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => respond(200, {}))
        );
        renderLive();
        act(() => latest().emit('policy', { data: '{"policy":"all"}' }));
        await act(async () => latest().fail());
        await act(async () => vi.advanceTimersByTime(1000));
        expect(latest().url).toBe('/api/classes/c1/stream/events?after=5');
    });

    it('lets go of the stream while the tab is hidden', () => {
        renderLive();
        const first = latest();
        act(() => first.emit('post', postEvent(9)));
        hidden = true;
        act(() => {
            document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(first.readyState).toBe(FakeEventSource.CLOSED);
        expect(sources()).toHaveLength(1);
        hidden = false;
        act(() => {
            document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(sources()).toHaveLength(2);
        expect(latest().url).toBe('/api/classes/c1/stream/events?after=9');
    });

    it('refetches on becoming visible when it started hidden', () => {
        hidden = true;
        const { invalidate } = renderLive();
        expect(sources()).toHaveLength(0);
        hidden = false;
        act(() => {
            document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(sources()).toHaveLength(1);
        act(() => {
            latest().emit('open');
            vi.advanceTimersByTime(300);
        });
        expect(invalidate).toHaveBeenCalledWith({
            queryKey: streamKey('u1', 'c1'),
        });
    });

    it('never opens a second source when the cursor changes', () => {
        const { rerender } = renderLive(5);
        rerender({ cursor: 12 });
        rerender({ cursor: undefined });
        expect(sources()).toHaveLength(1);
    });

    it('closes the source on unmount', () => {
        const { unmount } = renderLive();
        const source = latest();
        unmount();
        expect(source.readyState).toBe(FakeEventSource.CLOSED);
    });
});
