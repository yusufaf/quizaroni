import { afterEach, describe, expect, test } from 'bun:test';
import {
    CARD_PROGRESS_PUSH_RESETS_MAX,
    CARD_PROGRESS_PUSH_ROWS_MAX,
    type CardProgressChanges,
    type CardProgressWire,
} from '@quizaroni/shared-types';
import {
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

const SET = '00000000-0000-4000-8000-00000000000a';

function row(card: string, lastStudied: string): CardProgressWire {
    return {
        cardUUID: card,
        studysetUUID: SET,
        lastStudied,
        nextReview: '2026-11-12T10:00:00.000Z',
        stability: 3.17,
        difficulty: 5.28,
        state: 'Review',
        reps: 2,
        lapses: 0,
        scheduledDays: 2,
        learningSteps: 0,
        masteryLevel: 'review',
    };
}

const push = (cookie: string, body: unknown) =>
    apiRequest(h!, '/api/progress/sync', { cookie, body });

const changes = (cookie: string, query = '') =>
    apiGet(h!, `/api/progress/changes${query}`, { cookie });

describe('/api/progress', () => {
    test('signed out gets 401 on both routes', async () => {
        h = await createRouteHarness();
        const [pushed, pulled] = await Promise.all([
            push('', { rows: [], resets: [] }),
            changes(''),
        ]);
        expect([pushed.status, pulled.status]).toEqual([401, 401]);
    });

    test('rows round-trip for their owner only', async () => {
        h = await createRouteHarness();
        const ada = await signUp(h);
        const other = await signUp(h);
        const rows = [
            row('c1', '2026-11-10T10:00:00.000Z'),
            row('c2', '2026-11-10T10:01:00.000Z'),
        ];

        const pushed = await push(ada.cookie, { rows, resets: [] });
        expect(pushed.status).toBe(200);
        expect(pushed.headers.get('Cache-Control')).toBe('no-store');
        expect(await pushed.json()).toEqual({ newer: [], rejected: [] });

        const pulled = await changes(ada.cookie, '?since=0');
        expect(pulled.status).toBe(200);
        expect(pulled.headers.get('Cache-Control')).toBe('no-store');
        const page = (await pulled.json()) as CardProgressChanges;
        expect(page.rows).toEqual([
            { ...rows[0]!, seq: 1 },
            { ...rows[1]!, seq: 2 },
        ]);
        expect([page.next, page.more, page.latest]).toEqual([2, false, 2]);

        const all = (await (
            await changes(ada.cookie)
        ).json()) as CardProgressChanges;
        expect(all.rows).toHaveLength(2);

        const theirs = (await (
            await changes(other.cookie)
        ).json()) as CardProgressChanges;
        expect(theirs.rows).toEqual([]);
        expect(theirs.latest).toBe(0);
    });

    test('bad pushes are refused', async () => {
        h = await createRouteHarness();
        const { cookie } = await signUp(h);
        const r = row('c1', '2026-11-10T10:00:00.000Z');
        const statuses = await Promise.all([
            push(cookie, {
                rows: Array.from(
                    { length: CARD_PROGRESS_PUSH_ROWS_MAX + 1 },
                    () => r
                ),
                resets: [],
            }),
            push(cookie, {
                rows: [],
                resets: Array.from(
                    { length: CARD_PROGRESS_PUSH_RESETS_MAX + 1 },
                    () => ({
                        studysetUUID: SET,
                        resetAt: '2026-11-10T10:00:00.000Z',
                    })
                ),
            }),
            push(cookie, {
                rows: [],
                resets: [],
                sentAt: '2026-11-10T10:00:00.000Z',
            }),
            apiRequest(h, '/api/progress/sync', {
                cookie,
                rawBody: '{not json',
            }),
            apiRequest(h, '/api/progress/sync', {
                cookie,
                rawBody: JSON.stringify({
                    rows: [],
                    resets: [],
                    pad: 'x'.repeat(600 * 1024),
                }),
            }),
        ]);
        expect(statuses.map((s) => s.status)).toEqual([
            400, 400, 400, 400, 413,
        ]);
    });

    test('a bad cursor is refused', async () => {
        h = await createRouteHarness();
        const { cookie } = await signUp(h);
        const statuses = await Promise.all([
            changes(cookie, '?since=abc'),
            changes(cookie, '?since=-1'),
            changes(cookie, '?since=1.5'),
            changes(cookie, '?since=1234567890123456'),
        ]);
        expect(statuses.map((s) => s.status)).toEqual([400, 400, 400, 400]);
    });
});
