import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { BASE_URL, CLIP_WINDOW, PORT } from './docs-shots/server';
import { ADMIN } from './smoke/server';

// Makes the pictures on the docs site, from a local build with sample data:
//   pnpm docs:shots                          rewrite the screenshots that changed
//   pnpm docs:shots --update-snapshots=none  only list them
//   pnpm docs:clips -g flashcards            record one clip (needs ffmpeg)

// The name smoke/account.ts reads.
const dataDir = (process.env.QZ_SMOKE_DATA_DIR ??= mkdtempSync(
    join(tmpdir(), 'qz-docs-')
));
const webDir = fileURLToPath(new URL('./dist', import.meta.url));

export default defineConfig({
    testDir: './docs-shots',
    workers: 1,
    timeout: 60_000,
    reporter: 'list',
    snapshotPathTemplate: '../../docs/src/assets/{arg}{ext}',
    updateSnapshots: 'none',
    expect: {
        timeout: 10_000,
        // The defaults save at 1x and let small color changes pass.
        toHaveScreenshot: { scale: 'device', threshold: 0 },
    },
    use: {
        baseURL: BASE_URL,
        colorScheme: 'light',
        locale: 'en-US',
        timezoneId: 'America/New_York',
        serviceWorkers: 'block',
        // So a renamed button fails soon, not after the whole test's timeout.
        actionTimeout: 10_000,
    },
    projects: [
        {
            name: 'shots',
            testMatch: '*.shots.ts',
            use: {
                viewport: { width: 1280, height: 800 },
                deviceScaleFactor: 2,
                reducedMotion: 'reduce',
            },
        },
        {
            name: 'clips',
            testMatch: '*.clips.ts',
            // Recording ignores deviceScaleFactor, so the browser itself runs
            // at 2x, and the page takes its size from the window.
            use: {
                viewport: null,
                launchOptions: {
                    args: [
                        '--force-device-scale-factor=2',
                        `--window-size=${CLIP_WINDOW.width},${CLIP_WINDOW.height}`,
                    ],
                },
            },
        },
    ],
    webServer: {
        command: `bun ../server/src/index.ts --web-dir "${webDir}" --port ${PORT} --data-dir "${dataDir}" --open-browser false`,
        url: `http://127.0.0.1:${PORT}/api/health`,
        reuseExistingServer: false,
        timeout: 60_000,
        env: {
            QZ_ADMIN_EMAIL: ADMIN.email,
            QZ_ADMIN_PASSWORD: ADMIN.pass,
            QZ_REGISTRATION_MODE: 'open',
            QZ_TRUST_PROXY: 'true',
            QZ_CLASSES: 'true',
            QZ_STREAM: 'true',
            QZ_LEADERBOARDS: 'true',
        },
    },
});
