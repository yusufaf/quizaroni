// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import {
    type CardProgressChanges,
    type CardProgressPush,
    type CardProgressPushResult,
    type CardProgressWire,
    compareProgress,
} from '@quizaroni/shared-types';
import { newProgress, reviewCard } from 'shared/utilities/srs';
import {
    useStudySessionStore,
    whenProgressSaved,
} from 'state/stores/studySession';
import { syncApiClient } from '../api/syncApiClient';
import { getCardProgressVersion } from '../cardProgressChanges';
import { getDatabase } from '../db';
import { claimLocalData, clearLocalData } from '../localData';
import { setClaimedOwner } from '../owner';
import {
    CARD_PROGRESS_PULL_GAP_MS,
    CARD_PROGRESS_PULL_INTERVAL_MS,
    pullCardProgress,
} from './cardProgressSync';
import { SyncEngine } from './SyncEngine';

// The server's merge, shared by the engine and the grade's own pull.
const server = vi.hoisted(() => ({
    seq: 0,
    pulls: 0,
    failing: false,
    // Holds the next pull's response, which is read before the wait.
    hold: null as Promise<void> | null,
    rows: new Map<string, unknown>(),
}));
type ServerRow = CardProgressWire & { seq: number };
const rows = server.rows as Map<string, ServerRow>;

vi.mock('../api/syncApiClient', () => ({
    syncApiClient: {
        pushCardProgress: vi.fn(),
        getCardProgressChanges: vi.fn(),
    },
}));

const push = async (
    batch: CardProgressPush
): Promise<CardProgressPushResult> => {
    for (const row of batch.rows) {
        const cur = rows.get(row.cardUUID);
        if (!cur || compareProgress(row, cur) > 0) {
            rows.set(row.cardUUID, { ...row, seq: ++server.seq });
        }
    }
    return { newer: [], rejected: [] };
};

const changes = async (since: number): Promise<CardProgressChanges> => {
    server.pulls++;
    if (server.failing) throw new TypeError('Failed to fetch');
    const page: CardProgressChanges = {
        rows: [...rows.values()].filter((r) => r.seq > since),
        resets: [],
        next: server.seq,
        more: false,
        latest: server.seq,
    };
    const { hold } = server;
    server.hold = null;
    await hold;
    return page;
};

const SECOND = 1000;
const DAY = 86_400_000;

// The card after `reviews` reviews on the phone, 10 days apart.
const phoneReview = (daysAgo: number, reviews: number): CardProgressWire => {
    let progress = newProgress('c1');
    for (let i = 0; i < reviews; i++) {
        const days = daysAgo + (reviews - 1 - i) * 10;
        progress = reviewCard(
            progress,
            'good',
            new Date(Date.now() - days * DAY)
        );
    }
    const row = { ...progress, studysetUUID: 'S' } as CardProgressWire;
    rows.set('c1', { ...row, seq: ++server.seq });
    return row;
};

const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const localReps = async () =>
    (await getDatabase().cardProgress.get('c1'))?.reps;

const setHidden = (hidden: boolean) =>
    Object.defineProperty(document, 'hidden', {
        configurable: true,
        value: hidden,
    });
const showPage = () => {
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
};

const grade = () => {
    const store = useStudySessionStore.getState();
    store.startSession({ studysetUUID: 'S', mode: 'flashcards', cards: [] });
    store.updateCardProgress('c1', 4);
};

let engine: SyncEngine;
let users = 0;

describe('card progress pulls while the page is open (#614)', () => {
    // The desktop has the card at 2 reviews and has just pulled.
    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.mocked(syncApiClient.pushCardProgress).mockImplementation(push);
        vi.mocked(syncApiClient.getCardProgressChanges).mockImplementation(
            changes
        );
        server.seq = 0;
        server.failing = false;
        server.hold = null;
        rows.clear();
        await claimLocalData(`pull-user-${++users}`);
        phoneReview(11, 2);
        await pullCardProgress();
        expect(await localReps()).toBe(2);
        server.pulls = 0;
        engine = new SyncEngine({
            apiClient: {
                updateStudyset: vi.fn(),
                createStudyset: vi.fn(),
                deleteStudyset: vi.fn(),
                updateUserMetadata: vi.fn(),
                pushCardProgress: push,
                getCardProgressChanges: changes,
            },
        });
    });

    afterEach(async () => {
        engine.stop();
        // Its network listeners outlive stop() and would answer the next
        // test's `online`.
        engine.setOptions({ enabled: false });
        Reflect.deleteProperty(document, 'hidden');
        useStudySessionStore.getState().resetSession();
        await clearLocalData();
        localStorage.clear();
        setClaimedOwner(null);
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    // Under 60 s, so the engine's own first pass doesn't pull.
    const AWAY = CARD_PROGRESS_PULL_GAP_MS + SECOND;

    it.each([
        ['the page is shown again', showPage],
        [
            'the window is focused',
            () => window.dispatchEvent(new Event('focus')),
        ],
    ])('picks up a review from another device when %s', async (_name, back) => {
        phoneReview(1, 3);
        pass(AWAY);
        engine.start();
        await settle();
        expect(server.pulls).toBe(0);
        const version = getCardProgressVersion();

        back();

        await vi.waitFor(async () => expect(await localReps()).toBe(3));
        expect(getCardProgressVersion()).toBeGreaterThan(version);
    });

    it.each([
        ['after a while', AWAY],
        ['seconds after the last pull', SECOND],
    ])(
        'builds a grade made on returning %s on the newer review',
        async (_name, away) => {
            const phone = phoneReview(1, 3);
            pass(away);
            engine.start();

            showPage();
            grade();
            await whenProgressSaved();
            await engine.forceSync();

            expect(rows.get('c1')?.reps).toBe(phone.reps + 1);
        }
    );

    it('does not count a pull that started before the return', async () => {
        let release!: () => void;
        server.hold = new Promise<void>((resolve) => {
            release = resolve;
        });
        pass(CARD_PROGRESS_PULL_INTERVAL_MS + SECOND);
        engine.start();
        await vi.waitFor(() => expect(server.pulls).toBe(1));
        const phone = phoneReview(1, 3);

        showPage();
        grade();
        release();
        await whenProgressSaved();
        await engine.forceSync();

        expect(server.pulls).toBe(2);
        expect(rows.get('c1')?.reps).toBe(phone.reps + 1);
    });

    it('pulls about once a minute with nothing to upload', async () => {
        pass(CARD_PROGRESS_PULL_INTERVAL_MS - 5 * SECOND);
        await engine.forceSync();
        expect(server.pulls).toBe(0);

        pass(6 * SECOND);
        await engine.forceSync();
        await engine.forceSync();
        expect(server.pulls).toBe(1);
    });

    it('does not pull on a hidden page', async () => {
        setHidden(true);
        pass(CARD_PROGRESS_PULL_INTERVAL_MS + SECOND);
        await engine.forceSync();
        expect(server.pulls).toBe(0);
    });

    it('pulls when the connection returns', async () => {
        phoneReview(1, 3);
        pass(AWAY);
        window.dispatchEvent(new Event('online'));
        await vi.waitFor(async () => expect(await localReps()).toBe(3));
    });

    it.each([
        ['', false],
        [' when the server is down', true],
    ])('switching tabs quickly makes one pull%s', async (_name, failing) => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        server.failing = failing;
        pass(AWAY);
        engine.start();
        for (let i = 0; i < 20; i++) {
            setHidden(true);
            document.dispatchEvent(new Event('visibilitychange'));
            showPage();
            window.dispatchEvent(new Event('focus'));
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
        await settle();
        expect(server.pulls).toBe(1);

        pass(AWAY);
        await engine.forceSync();
        expect(server.pulls).toBe(2);
    });

    it('a failed background pull does not show as a sync error', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        server.failing = true;
        pass(CARD_PROGRESS_PULL_INTERVAL_MS + SECOND);
        await engine.forceSync();

        expect(server.pulls).toBe(1);
        expect(warn).toHaveBeenCalled();
        expect(engine.getState()).toMatchObject({
            status: 'idle',
            error: null,
        });
    });
});
