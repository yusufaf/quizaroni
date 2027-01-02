import * as adventurer from '@dicebear/adventurer';
import * as avataaars from '@dicebear/avataaars';
import * as bottts from '@dicebear/bottts';
import { createAvatar } from '@dicebear/core';
import * as lorelei from '@dicebear/lorelei';
import * as thumbs from '@dicebear/thumbs';
import {
    AVATAR_SIZE,
    type AvatarPresetId,
    avatarSeed,
    avatarStyleOf,
} from '@quizaroni/shared-types';

const STYLES = { adventurer, avataaars, bottts, lorelei, thumbs };

// The same picture as the web app's (avatarUtils.ts), drawn again from its
// preset. Both packages must be the same version, which Renovate keeps.
export function drawAvatar(userId: string, preset: AvatarPresetId): string {
    return createAvatar(
        // Each style has its own options type; only shared options are passed.
        STYLES[avatarStyleOf(preset)] as Parameters<typeof createAvatar>[0],
        { seed: avatarSeed(userId, preset), size: AVATAR_SIZE }
    ).toString();
}
