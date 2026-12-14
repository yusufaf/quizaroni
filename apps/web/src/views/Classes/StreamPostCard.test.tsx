// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { StreamPost } from 'state/api/classStreamAPI';
import StreamPostCard from './StreamPostCard';

const mocks = vi.hoisted(() => ({
    comment: vi.fn(),
    pin: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

vi.mock('state/api/classStreamAPI', () => ({
    useCreateStreamComment: () => ({ mutateAsync: mocks.comment }),
    useSetStreamPin: () => ({ mutate: mocks.pin, isPending: false }),
}));

const post = (over: Partial<StreamPost> = {}): StreamPost => ({
    id: 3,
    authorId: 't1',
    authorName: 'Tom',
    authorRole: 'owner',
    body: 'Line one\nLine two',
    createdAt: '2026-12-01T10:00:00.000Z',
    kind: 'announcement',
    pinnedAt: null,
    comments: [
        {
            id: 4,
            authorId: 'u2',
            authorName: 'Bea',
            authorRole: null,
            body: 'thanks',
            createdAt: '2026-12-01T11:00:00.000Z',
        },
    ],
    ...over,
});

const renderCard = (
    over: Partial<StreamPost> = {},
    o: { canComment?: boolean; canModerate?: boolean } = {}
) =>
    render(
        <StreamPostCard
            classId="c1"
            post={post(over)}
            canComment={o.canComment ?? true}
            canModerate={o.canModerate ?? false}
        />
    );

beforeEach(() => {
    mocks.comment.mockReset();
    mocks.pin.mockReset();
});

describe('StreamPostCard', () => {
    it('names the article by its author and shows the comments', () => {
        renderCard();
        expect(screen.getByRole('article', { name: 'Tom' })).toBeTruthy();
        expect(screen.getByText('classes.roles.owner')).toBeTruthy();
        expect(screen.getByText('classes.stream.announcement')).toBeTruthy();
        expect(screen.getByText('thanks')).toBeTruthy();
    });

    it('offers pinning only to moderators, on announcements', () => {
        const { unmount } = renderCard({}, { canModerate: false });
        expect(
            screen.queryByRole('button', { name: 'classes.stream.pin' })
        ).toBeNull();
        unmount();
        const student = renderCard({ kind: 'post' }, { canModerate: true });
        expect(
            screen.queryByRole('button', { name: 'classes.stream.pin' })
        ).toBeNull();
        student.unmount();
        renderCard({}, { canModerate: true });
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.stream.pin' })
        );
        expect(mocks.pin.mock.calls[0]![0]).toEqual({
            postId: 3,
            pinned: true,
        });
    });

    it('unpins a pinned announcement', () => {
        renderCard(
            { pinnedAt: '2026-12-02T10:00:00.000Z' },
            { canModerate: true }
        );
        expect(screen.getByText('classes.stream.pinned')).toBeTruthy();
        fireEvent.click(
            screen.getByRole('button', { name: 'classes.stream.unpin' })
        );
        expect(mocks.pin.mock.calls[0]![0]).toEqual({
            postId: 3,
            pinned: false,
        });
    });

    it('submits a comment on the post', async () => {
        mocks.comment.mockResolvedValue({});
        renderCard();
        fireEvent.change(
            screen.getByRole('textbox', {
                name: 'classes.stream.commentLabel',
            }),
            { target: { value: 'nice' } }
        );
        await act(async () => {
            fireEvent.click(
                screen.getByRole('button', {
                    name: 'classes.stream.commentSubmit',
                })
            );
        });
        expect(mocks.comment).toHaveBeenCalledWith({ postId: 3, body: 'nice' });
    });

    it('hides the comment box when commenting is off', () => {
        renderCard({}, { canComment: false });
        expect(
            screen.queryByRole('textbox', {
                name: 'classes.stream.commentLabel',
            })
        ).toBeNull();
    });
});
