import { detailShot, expect, pageShot, test } from './fixtures';
import { post } from '../smoke/account';
import { BIOLOGY, CAPITALS, createSet, signIn, SPANISH } from './seed';

const BONES = {
    title: 'Bones of the leg',
    cards: [
        { term: 'Femur', definition: 'The thigh bone' },
        { term: 'Patella', definition: 'The kneecap' },
        { term: 'Tibia', definition: 'The shin bone' },
        { term: 'Fibula', definition: 'The thinner bone beside the tibia' },
    ],
};

test('public profile', async ({ page }) => {
    await signIn(page, 'profile-owner', 'Maya Chen');
    await post(page, 'users/update-username', { username: 'maya_makes_sets' });
    const ids: string[] = [];
    for (const [set, subject] of [
        [BONES, 'medicine-health'],
        [CAPITALS, 'geography'],
        [SPANISH, 'languages'],
        [BIOLOGY, 'science'],
    ] as const) {
        const studysetUUID = await createSet(page, set);
        ids.push(studysetUUID);
        await post(page, 'studysets/publish-studyset', {
            studysetUUID,
            subject,
        });
    }

    // Tall enough that filling in the form doesn't scroll it.
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.goto('/settings?tab=PublicProfile');
    await page
        .getByLabel('About me')
        .fill('Biology student. I turn my lecture notes into sets.');
    await page.getByLabel('Favorite subject').selectOption('science');
    await page.getByRole('radio', { name: 'Farfalle' }).check();
    await page.mouse.move(0, 0);
    const heading = page.getByRole('heading', {
        name: 'Your public profile is off',
    });
    await detailShot(
        page,
        ['guide', 'public-profile-settings.png'],
        [
            heading,
            page.getByRole('heading', {
                name: "If it's on, anyone on the internet can see",
            }),
            page.getByRole('radio', { name: 'Farfalle' }),
        ],
        { width: 900 }
    );

    await post(page, 'public-profile/turn-on', {
        about: 'Biology student. I turn my lecture notes into sets.',
        favoriteSubject: 'science',
        favoritePasta: 'farfalle',
        pinnedSets: [ids[3], ids[0]],
    });
    await page.context().clearCookies();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/u/maya_makes_sets');
    await expect(
        page.getByRole('heading', { name: 'More public sets' })
    ).toBeVisible();
    await pageShot(page, ['guide', 'public-profile.png']);
});
