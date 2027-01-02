import { DETAIL, detailShot, expect, pageShot, test } from './fixtures';
import { post } from '../smoke/account';
import { BIOLOGY, createSet, signIn } from './seed';

test('appearance', async ({ page }) => {
    await signIn(page, 'sam-settings');
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.goto('/settings');
    await detailShot(
        page,
        ['guide', 'appearance.png'],
        [
            page.getByText('Appearance', { exact: true }),
            page.getByText(/^System follows your device/),
            page.getByText('Gruvbox Light', { exact: true }),
        ],
        { width: 850 }
    );
});

test('offline icon', async ({ page, context }) => {
    await signIn(page, 'sam-offline');
    await page.setViewportSize(DETAIL);
    await page.goto('/');
    await expect(
        page.getByRole('button', { name: 'All changes synced' })
    ).toBeVisible();
    await context.setOffline(true);
    const icon = page.getByRole('button', { name: 'Offline mode' });
    await icon.hover();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await detailShot(
        page,
        ['guide', 'offline.png'],
        [icon, page.getByRole('tooltip')],
        { width: 720, pad: 16 }
    );
});

test('AI assistant', async ({ page }) => {
    await signIn(page, 'sam-assistant');
    const id = await createSet(page, BIOLOGY);
    await page.route('**/api/ai/models', (route) =>
        route.fulfill({ json: { models: [] } })
    );
    await page.route('**/api/ai/chat', (route) =>
        route.fulfill({
            json: {
                content:
                    'Diffusion is any substance spreading from high to low concentration. Osmosis is the same thing for water, and it happens through a membrane.',
            },
        })
    );
    await post(page, 'users/update-metadata', {
        updates: { aiProvider: 'openai', aiModel: 'gpt-4o-mini' },
    });
    await page.goto('/settings');
    await page.getByRole('tab', { name: 'AI Settings' }).click();
    await page.getByLabel('API Key').first().fill('sample');
    await page.getByRole('button', { name: 'Save Key' }).click();
    await expect(page.getByText('Key configured')).toBeVisible();
    await page.goto(`/view/${id}`);
    await page.getByRole('button', { name: 'AI Study Assistant' }).click();
    const question = page.getByPlaceholder('Ask a question...').first();
    await question.fill('How are diffusion and osmosis different?');
    await question.press('Enter');
    await expect(page.getByText(/spreading from high to low/)).toBeVisible();
    await pageShot(page, ['guide', 'ai-assistant.png']);
});
