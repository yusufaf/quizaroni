import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { CLIP_WINDOW } from './server';

const OUT = fileURLToPath(
    new URL('../../../docs/public/clips/', import.meta.url)
);
const NAV_HEIGHT = 65;
const MAX_KB = 500;

function ffmpeg(args: string[]) {
    try {
        execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], {
            stdio: ['ignore', 'ignore', 'pipe'],
        });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            throw new Error('Clips need ffmpeg on the PATH, with libx264.');
        }
        throw error;
    }
}

/** A pause long enough to follow, in the finished clip. */
export const beat = (page: Page, ms = 900) => page.waitForTimeout(ms);

/**
 * Records what `act` does, without the top bar, as docs/public/clips/<name>.mp4.
 * The still shown before it plays is the frame where `act` calls `poster`.
 */
export async function record(
    page: Page,
    name: string,
    act: (poster: () => void) => Promise<void>
) {
    mkdirSync(OUT, { recursive: true });
    // Outside the docs, so a failed run leaves nothing to commit by accident.
    const rawDir = mkdtempSync(join(tmpdir(), 'qz-clip-'));
    const raw = join(rawDir, `${name}.webm`);
    await page.evaluate(() => document.fonts.ready);
    await page.screencast.showActions({
        duration: 400,
        style: { title: 'display: none' },
    });
    await page.screencast.start({
        path: raw,
        size: { width: CLIP_WINDOW.width * 2, height: CLIP_WINDOW.height * 2 },
        quality: 100,
    });
    const started = Date.now();
    let posterAt = 0;
    await act(() => {
        posterAt = (Date.now() - started) / 1000;
    });
    await page.screencast.stop();

    const crop = `crop=iw:ih-${NAV_HEIGHT * 2}:0:${NAV_HEIGHT * 2},scale=1440:-2:flags=lanczos`;
    ffmpeg([
        ...['-i', raw],
        // Two still seconds before it starts over.
        ...['-vf', `${crop},tpad=stop_mode=clone:stop_duration=2`],
        ...['-c:v', 'libx264', '-preset', 'veryslow', '-crf', '24'],
        ...['-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an'],
        `${OUT}${name}.mp4`,
    ]);
    ffmpeg([
        ...['-ss', posterAt.toFixed(2), '-i', raw, '-frames:v', '1'],
        ...['-vf', crop, '-quality', '85', `${OUT}${name}.webp`],
    ]);
    rmSync(rawDir, { recursive: true });
    const kb = Math.round(statSync(`${OUT}${name}.mp4`).size / 1024);
    if (kb > MAX_KB) throw new Error(`${name}.mp4 is ${kb} KB, over ${MAX_KB}`);
}
