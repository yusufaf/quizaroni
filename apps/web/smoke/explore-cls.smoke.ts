import { expect, test, type Route } from '@playwright/test';

// Lighthouse measures /explore on a 412px phone, signed out. The layout
// shift came from Featured landing after the Community feed had painted,
// so the API replies are staged in that order: on localhost both would
// otherwise answer before the first paint and hide the shift.
const FEED_DELAY_MS = 100;
const FEATURED_DELAY_MS = 500;

const summary = (n: number) => ({
    studysetUUID: `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`,
    title: `Smoke set ${n}`,
    description: 'A public set for the layout shift check',
    subject: 'math',
    termCount: 4,
    previews: [
        { term: `Term ${n}`, definition: `Definition ${n}` },
        { term: `Term ${n}b`, definition: `Definition ${n}b` },
    ],
    username: 'smoke',
    publishedAt: '2026-10-01T00:00:00.000Z',
    updatedAt: null,
});

const fulfillLater = (route: Route, delayMs: number, body: unknown) =>
    new Promise<void>((resolve) => {
        setTimeout(() => {
            void route
                .fulfill({ json: body })
                .catch(() => {})
                .finally(resolve);
        }, delayMs);
    });

test.use({ viewport: { width: 412, height: 823 } });

test('/explore keeps its layout while Featured loads', async ({ page }) => {
    await page.addInitScript(() => {
        const w = window as unknown as {
            __cls: number;
            __clsSupported: boolean;
        };
        w.__cls = 0;
        w.__clsSupported =
            PerformanceObserver.supportedEntryTypes.includes('layout-shift');
        new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as unknown as {
                value: number;
                hadRecentInput: boolean;
            }[]) {
                if (!entry.hadRecentInput) w.__cls += entry.value;
            }
        }).observe({ type: 'layout-shift', buffered: true });
    });

    // Counted, so a route that stops matching fails the test instead of
    // letting both replies arrive before the first paint.
    const hits = { feed: 0, featured: 0 };
    await page.route(/\/public\/explore(\?|$)/, (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('featured')) {
            hits.featured += 1;
            return fulfillLater(route, FEATURED_DELAY_MS, {
                items: [1, 2, 3, 4].map(summary),
                nextCursor: null,
                featured: true,
            });
        }
        hits.feed += 1;
        return fulfillLater(route, FEED_DELAY_MS, {
            items: Array.from({ length: 12 }, (_, i) => summary(100 + i)),
            nextCursor: null,
            total: 12,
        });
    });

    await page.goto('/explore');
    await expect(
        page.getByRole('heading', { level: 2, name: 'Featured' })
    ).toBeVisible();
    await expect(page.getByText('Smoke set 111')).toBeAttached();
    // Let the last layout and paint settle before reading the total.
    const cls = await page.evaluate(
        () =>
            new Promise<{ cls: number; supported: boolean }>((resolve) => {
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => {
                        const w = window as unknown as {
                            __cls: number;
                            __clsSupported: boolean;
                        };
                        resolve({
                            cls: w.__cls,
                            supported: w.__clsSupported,
                        });
                    })
                );
            })
    );

    expect(hits.featured, 'Featured request not staged').toBeGreaterThan(0);
    expect(hits.feed, 'feed request not staged').toBeGreaterThan(0);
    console.log(`/explore CLS: ${cls.cls.toFixed(4)}`);
    expect(cls.supported, 'layout-shift entries are not supported').toBe(true);
    expect(cls.cls).toBeLessThan(0.1);
});
