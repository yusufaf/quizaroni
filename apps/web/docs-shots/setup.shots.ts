import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DETAIL, detailShot, test } from './fixtures';
import { NEW_PORT } from './server';

test.use({ baseURL: `http://localhost:${NEW_PORT}`, viewport: DETAIL });

test('setup wizard', async ({ page }) => {
    const token = readFileSync(
        join(process.env.QZ_DOCS_NEW_DATA_DIR!, 'setup-token'),
        'utf8'
    ).trim();
    await page.goto('/setup');
    await page.getByLabel('Setup token').fill(token);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByLabel('Public URL').fill('https://quizaroni.example.com');
    await page.getByRole('heading', { level: 1 }).click();
    await detailShot(
        page,
        ['self-host', 'setup.png'],
        [
            page.getByRole('heading', { level: 1 }),
            page.getByRole('button', { name: 'Next' }),
        ],
        { width: 760 }
    );
});
