// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { renderHook, waitFor } from '@testing-library/react';
import type { AvatarMetadata, User } from 'shared/types';
import {
    generateDiceBearUrl,
    getAvatarPresets,
} from 'shared/utilities/avatarUtils';
import { usePresetAvatar } from './usePresetAvatar';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('state/api/usersAPI', () => ({
    useUpdateUserMetadata: () => ({ mutate }),
}));

const ME = '11111111-1111-4111-8111-111111111111';
const pictureOf = (userUUID: string, index: number) => {
    const { id, style, seed } = getAvatarPresets(userUUID)[index]!;
    return { id, value: generateDiceBearUrl(style, seed) };
};
const check = (avatar?: AvatarMetadata) =>
    renderHook(() =>
        usePresetAvatar({ userUUID: ME, metadata: { avatar } } as User)
    ).result;

beforeEach(() => mutate.mockReset());

it('names the preset of a picture chosen before there were profiles', async () => {
    const { id, value } = pictureOf(ME, 7);
    const result = check({ type: 'dicebear', value });
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(true));
    expect(mutate).toHaveBeenCalledExactlyOnceWith({
        updates: { avatar: { type: 'dicebear', value, preset: id } },
    });
});

it('keeps a saved name when DiceBear now draws the picture differently', () => {
    const { id } = pictureOf(ME, 7);
    const value = 'data:image/svg+xml,drawn-by-an-older-version';
    expect(check({ type: 'dicebear', value, preset: id }).current).toBe(true);
    expect(mutate).not.toHaveBeenCalled();
});

it("doesn't name another account's picture", async () => {
    const { value } = pictureOf('22222222-2222-4222-8222-222222222222', 7);
    const result = check({ type: 'dicebear', value });
    await waitFor(() => expect(result.current).toBe(false));
    expect(mutate).not.toHaveBeenCalled();
});

it.each([undefined, { type: 'upload', value: 'https://h/me.png' } as const])(
    'an uploaded photo or no picture is not shown (%o)',
    (avatar) => {
        expect(check(avatar).current).toBe(false);
        expect(mutate).not.toHaveBeenCalled();
    }
);
