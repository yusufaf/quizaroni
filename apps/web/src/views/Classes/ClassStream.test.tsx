// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type {
    ClassStreamPage,
    StreamPost,
    StreamPostEvent,
} from 'state/api/classStreamAPI';
import { HttpError } from 'state/api/apiClient';
import ClassStream from './ClassStream';

const mocks = vi.hoisted(() => ({
    stream: {} as Record<string, unknown>,
    live: vi.fn(),
    createPost: vi.fn(),
    setPolicy: vi.fn(),
    fetchNextPage: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: Record<string, unknown>) =>
            o ? `${k}:${JSON.stringify(o)}` : k,
    }),
}));

vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

vi.mock('state/api/classStreamAPI', () => ({
    useClassStream: () => mocks.stream,
    useClassStreamLive: (...args: unknown[]) => mocks.live(...args),
    useCreateStreamPost: () => ({ mutateAsync: mocks.createPost }),
    useSetStreamPolicy: () => ({ mutate: mocks.setPolicy, isPending: false }),
    useCreateStreamComment: () => ({ mutateAsync: vi.fn() }),
    useSetStreamPin: () => ({ mutate: vi.fn(), isPending: false }),
}));

const post = (id: number, over: Partial<StreamPost> = {}): StreamPost => ({
    id,
    authorId: 'u2',
    authorName: 'Bea',
    authorRole: 'student',
    body: `post ${id}`,
    createdAt: '2026-12-01T10:00:00.000Z',
    kind: 'post',
    pinnedAt: null,
    comments: [],
    ...over,
});

const page = (over: Partial<ClassStreamPage> = {}): ClassStreamPage => ({
    policy: 'all',
    canPost: true,
    canComment: true,
    canModerate: false,
    pinned: [],
    posts: [],
    nextBefore: null,
    cursor: 4,
    ...over,
});

const loaded = (
    pages: ClassStreamPage[],
    over: Record<string, unknown> = {}
) => {
    mocks.stream = {
        data: { pages },
        isPending: false,
        isError: false,
        isFetchedAfterMount: true,
        hasNextPage: false,
        isFetchingNextPage: false,
        fetchNextPage: mocks.fetchNextPage,
        ...over,
    };
};

const onPosts = () =>
    mocks.live.mock.calls.at(-1)![2] as (events: StreamPostEvent[]) => void;

beforeEach(() => {
    mocks.live.mockReset();
    mocks.createPost.mockReset();
    mocks.setPolicy.mockReset();
    mocks.fetchNextPage.mockReset();
    loaded([page()]);
});

describe('ClassStream', () => {
    it('lets a student post under the all policy', () => {
        render(<ClassStream classId="c1" />);
        expect(
            screen.getByRole('textbox', { name: 'classes.stream.postLabel' })
        ).toBeTruthy();
        expect(screen.queryByText('classes.stream.commentOnlyNote')).toBeNull();
    });

    it('explains why a student cannot post', () => {
        loaded([page({ policy: 'comment_only', canPost: false })]);
        const { unmount } = render(<ClassStream classId="c1" />);
        expect(
            screen.queryByRole('textbox', { name: 'classes.stream.postLabel' })
        ).toBeNull();
        expect(screen.getByText('classes.stream.commentOnlyNote')).toBeTruthy();
        unmount();
        loaded([
            page({ policy: 'teacher_only', canPost: false, canComment: false }),
        ]);
        render(<ClassStream classId="c1" />);
        expect(screen.getByText('classes.stream.teacherOnlyNote')).toBeTruthy();
    });

    it('gives teachers the announce box and the policy picker', () => {
        loaded([page({ canModerate: true })]);
        render(<ClassStream classId="c1" />);
        expect(
            screen.getByRole('textbox', {
                name: 'classes.stream.announceLabel',
            })
        ).toBeTruthy();
        fireEvent.mouseDown(
            screen.getByRole('combobox', {
                name: 'classes.stream.policy.label',
            })
        );
        fireEvent.click(
            screen.getByRole('option', {
                name: 'classes.stream.policy.teacher_only',
            })
        );
        expect(mocks.setPolicy.mock.calls[0]![0]).toBe('teacher_only');
    });

    it('hides the policy picker from students', () => {
        render(<ClassStream classId="c1" />);
        expect(
            screen.queryByRole('combobox', {
                name: 'classes.stream.policy.label',
            })
        ).toBeNull();
    });

    it('announces new posts politely without moving focus', () => {
        render(<ClassStream classId="c1" />);
        const box = screen.getByRole('textbox', {
            name: 'classes.stream.postLabel',
        });
        box.focus();
        const event: StreamPostEvent = {
            id: 5,
            postId: 5,
            kind: 'announcement',
            authorId: 't1',
            authorName: 'Tom',
        };
        act(() => onPosts()([event]));
        const status = screen.getByRole('status');
        expect(status.getAttribute('aria-live')).toBe('polite');
        expect(status.textContent).toBe(
            'classes.stream.live.announcement:{"name":"Tom"}'
        );
        expect(document.activeElement).toBe(box);
        act(() => onPosts()([event, { ...event, id: 6 }]));
        expect(status.textContent).toBe('classes.stream.live.many:{"count":2}');
    });

    it('re-announces a repeated message', () => {
        render(<ClassStream classId="c1" />);
        const event: StreamPostEvent = {
            id: 5,
            postId: 5,
            kind: 'post',
            authorId: 'u2',
            authorName: 'Bea',
        };
        act(() => onPosts()([event]));
        const before = screen.getByRole('status').textContent;
        act(() => onPosts()([{ ...event, id: 6 }]));
        expect(screen.getByRole('status').textContent).not.toBe(before);
    });

    it('starts live updates only from a cursor fetched after mount', () => {
        loaded([page({ cursor: 9 })], { isFetchedAfterMount: false });
        const { rerender } = render(<ClassStream classId="c1" />);
        expect(mocks.live.mock.calls.at(-1)![1]).toBeUndefined();
        loaded([page({ cursor: 9 })]);
        rerender(<ClassStream classId="c1" />);
        expect(mocks.live.mock.calls.at(-1)!.slice(0, 2)).toEqual(['c1', 9]);
    });

    it('shows pinned announcements before the feed', () => {
        loaded([
            page({
                pinned: [
                    post(1, {
                        kind: 'announcement',
                        pinnedAt: '2026-12-02T10:00:00.000Z',
                        body: 'pinned one',
                    }),
                ],
                posts: [post(2, { body: 'feed one' })],
            }),
        ]);
        render(<ClassStream classId="c1" />);
        const articles = screen.getAllByRole('article');
        expect(within(articles[0]!).getByText('pinned one')).toBeTruthy();
        expect(within(articles[1]!).getByText('feed one')).toBeTruthy();
    });

    it('loads older posts on request', () => {
        loaded([page({ posts: [post(2)] }), page({ posts: [post(1)] })], {
            hasNextPage: true,
        });
        render(<ClassStream classId="c1" />);
        expect(screen.getAllByRole('article')).toHaveLength(2);
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.stream.older' })
        );
        expect(mocks.fetchNextPage).toHaveBeenCalled();
    });

    it('keeps loaded posts on screen when a refresh fails', () => {
        loaded([page({ posts: [post(2, { body: 'still here' })] })], {
            isError: true,
            isRefetchError: true,
            error: new HttpError(502, 'Bad gateway'),
        });
        render(<ClassStream classId="c1" />);
        expect(screen.getByText('still here')).toBeTruthy();
        expect(screen.getByText('classes.stream.refreshFailed')).toBeTruthy();
        expect(screen.queryByText('classes.stream.loadFailed')).toBeNull();
    });

    it('drops loaded posts once the user has lost access', () => {
        loaded([page({ posts: [post(2, { body: 'gone' })] })], {
            isError: true,
            isRefetchError: true,
            error: new HttpError(404, 'Not found'),
        });
        render(<ClassStream classId="c1" />);
        expect(screen.queryByText('gone')).toBeNull();
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.stream.loadFailed'
        );
    });

    it('says when older posts failed to load, and keeps the rest', () => {
        loaded([page({ posts: [post(2, { body: 'kept' })] })], {
            isError: true,
            isFetchNextPageError: true,
            error: new HttpError(404, 'Not found'),
        });
        render(<ClassStream classId="c1" />);
        expect(screen.getByText('kept')).toBeTruthy();
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.stream.olderFailed'
        );
    });

    it('shows one warning when a refresh and older posts both failed', () => {
        loaded([page({ posts: [post(2)] })], {
            isError: true,
            isRefetchError: true,
            isFetchNextPageError: true,
            error: new HttpError(502, 'Bad gateway'),
        });
        render(<ClassStream classId="c1" />);
        expect(screen.getAllByRole('alert')).toHaveLength(1);
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.stream.refreshFailed'
        );
    });

    it('says when there are no posts, and when loading failed', () => {
        const { unmount } = render(<ClassStream classId="c1" />);
        expect(screen.getByText('classes.stream.empty')).toBeTruthy();
        unmount();
        mocks.stream = { isPending: false, isError: true };
        render(<ClassStream classId="c1" />);
        expect(screen.getByRole('alert').textContent).toBe(
            'classes.stream.loadFailed'
        );
    });

    it('posts the trimmed text and clears the box', async () => {
        mocks.createPost.mockResolvedValue({});
        render(<ClassStream classId="c1" />);
        const box = screen.getByRole('textbox', {
            name: 'classes.stream.postLabel',
        }) as HTMLTextAreaElement;
        fireEvent.change(box, { target: { value: '  hello  ' } });
        await act(async () => {
            fireEvent.click(
                screen.getByRole('button', { name: 'classes.stream.submit' })
            );
        });
        expect(mocks.createPost).toHaveBeenCalledWith('hello');
        expect(box.value).toBe('');
    });
});
