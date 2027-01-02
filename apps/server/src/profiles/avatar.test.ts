import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { AVATAR_PRESET_IDS } from '@quizaroni/shared-types';
import { drawAvatar } from './avatar';

const USER = '3f0c2f3e-7a51-4c58-9d0c-4f6f3c1f2a11';

// Loaded by path, so this package's type check leaves the web app alone.
const webAvatars = (await import(
    join(import.meta.dir, '../../../web/src/shared/utilities/avatarUtils.ts')
)) as {
    getAvatarPresets(userId: string): { id: string; style: string; seed: string }[];
    generateAvatarDataUri(style: string, seed: string): string;
};

describe('drawAvatar', () => {
    test('draws the same pictures as the web app', () => {
        const web = webAvatars
            .getAvatarPresets(USER)
            .map(({ id, style, seed }) => [
                id,
                webAvatars.generateAvatarDataUri(style, seed),
            ]);
        const server = AVATAR_PRESET_IDS.map((id) => [
            id,
            `data:image/svg+xml;utf8,${encodeURIComponent(drawAvatar(USER, id))}`,
        ]);
        expect(server).toEqual(web);
    });

    test('there are 40 presets and each is its own picture', () => {
        const pictures = AVATAR_PRESET_IDS.map((id) => drawAvatar(USER, id));
        expect(pictures).toHaveLength(40);
        expect(new Set(pictures).size).toBe(40);
    });

    test.each([...AVATAR_PRESET_IDS])(
        '%s is an SVG without the account id, a script or an outside address',
        (id) => {
            const svg = drawAvatar(USER, id);
            expect(svg).toStartWith('<svg');
            expect(svg).not.toContain(USER);
            expect(svg).not.toMatch(/<script|<foreignObject|\son\w+=/i);
            expect(svg).not.toMatch(/(?:href|src)="(?!#)/i);
            expect(drawAvatar(USER, id)).toBe(svg);
        }
    );
});
