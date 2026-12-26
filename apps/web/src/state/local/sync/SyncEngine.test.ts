// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
    DEFAULT_NOTIFICATION_PREFERENCES,
    DEFAULT_USER_DATA,
} from 'shared/constants';
import type { Studyset, User, UUID } from 'shared/types';
import { HttpError } from 'state/api/apiClient';
import { getDatabase, hasPendingSync } from '../db';
import { claimLocalData, clearLocalData } from '../localData';
import { setClaimedOwner } from '../owner';
import { studysetRepository, userRepository } from '../repositories';
import { cardProgressRepository } from '../repositories/CardProgressRepository';
import { newProgress, reviewCard } from 'shared/utilities/srs';
import {
    CARD_PROGRESS_PULL_GAP_MS,
    pullCardProgress,
} from './cardProgressSync';
import { flushActivity } from './activitySync';
import { SyncEngine, isRetryableSyncError } from './SyncEngine';

vi.mock('./activitySync', () => ({
    flushActivity: vi.fn(() => Promise.resolve()),
}));

afterEach(async () => {
    await clearLocalData();
    localStorage.clear();
    setClaimedOwner(null);
    vi.useRealTimers();
});

const apiClientWith = (
    updateUserMetadata: (updates: Record<string, unknown>) => Promise<unknown>
) => ({
    updateUserMetadata,
    updateStudyset: vi.fn(),
    createStudyset: vi.fn(),
    deleteStudyset: vi.fn(),
});

const set = (id: string) =>
    ({
        studysetUUID: id,
        userUUID: 'user-1',
        title: `Set ${id}`,
        description: '',
        labels: [],
        cards: [],
    }) as unknown as Studyset;

const fakeApi = () => ({
    updateUserMetadata: vi.fn().mockResolvedValue({}),
    updateStudyset: vi.fn().mockResolvedValue({}),
    createStudyset: vi.fn().mockResolvedValue({}),
    deleteStudyset: vi.fn().mockResolvedValue({}),
});

const pendingIds = async () =>
    (await studysetRepository.getPendingChanges()).map((s) => s.studysetUUID);

describe('SyncEngine', () => {
    it('syncs a pending user without the server-managed metadata keys (#207)', async () => {
        const editable = {
            ...DEFAULT_USER_DATA.metadata,
            defaultTheme: 'light' as const,
            namedColors: [{ color: '#000000', name: 'n' }],
        };
        const user: User = {
            ...DEFAULT_USER_DATA,
            userUUID: 'user-1',
            metadata: {
                ...editable,
                gamification: {
                    currentStreak: 3,
                    longestStreak: 3,
                    lastStudyDate: null,
                    unlockedAchievementIds: [],
                    unlockedAtById: {},
                    studiedStudysetUUIDs: [],
                    studysetSessionCounts: {},
                },
                customAchievements: [],
                notifications: DEFAULT_NOTIFICATION_PREFERENCES,
            },
        };
        await claimLocalData('user-1');
        await userRepository.create(user);
        const updateUserMetadata = vi.fn().mockResolvedValue({});
        const engine = new SyncEngine({
            apiClient: apiClientWith(updateUserMetadata),
        });

        await engine.forceSync();

        expect(updateUserMetadata).toHaveBeenCalledExactlyOnceWith(editable);
        expect(await userRepository.getPendingChanges()).toEqual([]);
    });

    it('a hung leaderboard upload does not hold up study sets', async () => {
        await claimLocalData('user-1');
        await studysetRepository.create(set('s1'));
        vi.mocked(flushActivity).mockReturnValueOnce(
            new Promise<void>(() => {})
        );
        const engine = new SyncEngine({ apiClient: fakeApi() });

        await engine.forceSync();

        expect(flushActivity).toHaveBeenCalled();
        expect(await pendingIds()).toEqual([]);
    });

    it('does not push before local data is claimed', async () => {
        await userRepository.create({
            ...DEFAULT_USER_DATA,
            userUUID: 'user-1',
        });
        const updateUserMetadata = vi.fn().mockResolvedValue({});
        const engine = new SyncEngine({
            apiClient: apiClientWith(updateUserMetadata),
        });

        await engine.forceSync();

        expect(updateUserMetadata).not.toHaveBeenCalled();
    });

    it('never pushes class sets or a student’s overlay (#273)', async () => {
        await claimLocalData('user-1');
        await getDatabase().classSets.put({
            ...set('class-set'),
            userUUID: 'teacher',
            _cachedAt: 1,
        });
        await getDatabase().classSetOverlays.put({
            userUUID: 'user-1',
            studysetUUID: 'class-set',
            favorited: true,
            labels: ['mine'],
            notes: { c1: [{ noteUUID: 'n1', text: 'my note' }] },
            updatedAt: 1,
        });
        const api = fakeApi();
        const engine = new SyncEngine({ apiClient: api });

        await engine.forceSync();

        expect(await hasPendingSync()).toBe(false);
        expect(api.updateStudyset).not.toHaveBeenCalled();
        expect(api.createStudyset).not.toHaveBeenCalled();
        expect(api.deleteStudyset).not.toHaveBeenCalled();
        expect(api.updateUserMetadata).not.toHaveBeenCalled();
    });

    describe('assignment answers (#278)', () => {
        const queueAnswer = async () => {
            const db = getDatabase();
            await db.answerSessions.put({
                id: 's1',
                userId: 'user-1',
                assignmentId: 'a1',
                studysetUUID: 'set-1',
                mode: 'flashcards',
                totalCards: 1,
                startedAt: '2026-06-05T12:00:00.000Z',
                completedAt: null,
                _updatedAt: 1,
            });
            await db.answerAttempts.put({
                id: 'attempt-1',
                sessionId: 's1',
                userId: 'user-1',
                cardUUID: 'c1',
                correct: true,
                answeredAt: '2026-06-05T12:00:10.000Z',
                prompt: 'Term',
                _createdAt: 1,
            });
        };

        it('uploads queued answers and counts them as pending until then', async () => {
            await claimLocalData('user-1');
            await queueAnswer();
            const uploadAnswers = vi.fn(async () => ({
                sessions: { accepted: ['s1'], rejected: [] },
                attempts: { accepted: ['attempt-1'], rejected: [] },
            }));
            const engine = new SyncEngine({
                apiClient: { ...fakeApi(), uploadAnswers },
            });

            await engine.forceSync();

            expect(uploadAnswers).toHaveBeenCalledOnce();
            expect(await hasPendingSync()).toBe(false);
            expect(engine.getState()).toMatchObject({
                status: 'idle',
                pendingCount: 0,
            });
        });

        it('without an upload client the answers stay queued', async () => {
            await claimLocalData('user-1');
            await queueAnswer();
            const engine = new SyncEngine({ apiClient: fakeApi() });

            await engine.forceSync();

            expect(await hasPendingSync()).toBe(true);
            // The session header and its answer.
            expect(engine.getState().pendingCount).toBe(2);
        });
    });

    describe('card progress (#289)', () => {
        // pulledFor is kept per account for the page load; a new account per
        // test starts unpulled.
        let accounts = 0;
        const account = () => `progress-user-${++accounts}`;
        const grade = (card: string) =>
            cardProgressRepository.upsert(
                reviewCard(newProgress(card), 'good', new Date()),
                'set-1'
            );
        const emptyPage = {
            rows: [],
            resets: [],
            next: 0,
            more: false,
            latest: 0,
        };

        it('uploads pending progress and counts it as pending until then', async () => {
            await claimLocalData(account());
            await grade('c1');
            const pushCardProgress = vi.fn(async () => ({
                newer: [],
                rejected: [],
            }));
            const engine = new SyncEngine({
                apiClient: { ...fakeApi(), pushCardProgress },
            });

            await engine.forceSync();

            expect(pushCardProgress).toHaveBeenCalledOnce();
            expect(await hasPendingSync()).toBe(false);
            expect(engine.getState().pendingCount).toBe(0);
        });

        it('without a progress client the rows stay pending', async () => {
            await claimLocalData(account());
            await grade('c1');
            const engine = new SyncEngine({ apiClient: fakeApi() });

            await engine.forceSync();

            expect(await hasPendingSync()).toBe(true);
            expect(engine.getState().pendingCount).toBe(1);
        });

        it('does not count progress studied signed out', async () => {
            await grade('c1');
            const engine = new SyncEngine({ apiClient: fakeApi() });
            await new Promise((resolve) => setTimeout(resolve, 20));
            expect(engine.getState().pendingCount).toBe(0);

            await claimLocalData(account());
            await engine.forceSync();
            expect(engine.getState().pendingCount).toBe(1);
        });

        it('retries a failed pull on the next pass, then only pushes', async () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            await claimLocalData(account());
            await expect(
                pullCardProgress({
                    push: async () => ({ newer: [], rejected: [] }),
                    changes: () => Promise.reject(new TypeError('offline')),
                })
            ).rejects.toThrow();

            const calls: string[] = [];
            const pushCardProgress = vi.fn(async () => {
                calls.push('push');
                return { newer: [], rejected: [] };
            });
            const getCardProgressChanges = vi.fn(async () => {
                calls.push('changes');
                return emptyPage;
            });
            const engine = new SyncEngine({
                apiClient: {
                    ...fakeApi(),
                    pushCardProgress,
                    getCardProgressChanges,
                },
            });

            await grade('c1');
            vi.setSystemTime(Date.now() + CARD_PROGRESS_PULL_GAP_MS + 1);
            await engine.forceSync();
            expect(calls).toEqual(['push', 'changes']);

            await grade('c2');
            await engine.forceSync();
            expect(calls).toEqual(['push', 'changes', 'push']);
        });
    });

    it('sends a set once when two passes start together', async () => {
        await claimLocalData('user-1');
        const api = fakeApi();
        const engine = new SyncEngine({ apiClient: api });
        await studysetRepository.create(set('a'));
        await engine.forceSync();
        await studysetRepository.update('a', { title: 'one' });

        await Promise.all([engine.forceSync(), engine.forceSync()]);

        expect(api.updateStudyset).toHaveBeenCalledOnce();
    });

    it('sends a set once when the connection drops and returns during a pass', async () => {
        await claimLocalData('user-1');
        const api = fakeApi();
        const engine = new SyncEngine({ apiClient: api });
        await studysetRepository.create(set('a'));
        await engine.forceSync();
        await studysetRepository.update('a', { title: 'one' });
        let respond!: (value: object) => void;
        api.updateStudyset.mockReturnValue(
            new Promise((resolve) => {
                respond = resolve;
            })
        );

        const pass = engine.forceSync();
        await vi.waitFor(() =>
            expect(api.updateStudyset).toHaveBeenCalledOnce()
        );
        window.dispatchEvent(new Event('offline'));
        window.dispatchEvent(new Event('online'));
        expect(engine.getState().status).toBe('syncing');
        const second = engine.forceSync();
        await new Promise((resolve) => setTimeout(resolve, 30));
        respond({});
        await Promise.all([pass, second]);

        expect(api.updateStudyset).toHaveBeenCalledOnce();
        expect(engine.getState().status).toBe('idle');

        // The next pass isn't blocked.
        await studysetRepository.update('a', { title: 'two' });
        await engine.forceSync();
        expect(api.updateStudyset).toHaveBeenCalledTimes(2);
    });

    describe('stale sets (#610)', () => {
        it('sends the revision the last save returned', async () => {
            await claimLocalData('user-1');
            const api = fakeApi();
            api.createStudyset.mockResolvedValue({ studyset: { revision: 0 } });
            api.updateStudyset.mockResolvedValue({ studyset: { revision: 1 } });
            const engine = new SyncEngine({ apiClient: api });
            await studysetRepository.create(set('a'));
            await engine.forceSync();

            for (const title of ['one', 'two']) {
                await studysetRepository.update('a', { title });
                await engine.forceSync();
            }
            expect(
                api.updateStudyset.mock.calls.map(([, sent]) => sent.revision)
            ).toEqual([0, 1]);
        });

        it.each(['create', 'update'] as const)(
            'keeps a set whose %s conflicts, and stops sending it',
            async (kind) => {
                vi.spyOn(console, 'error').mockImplementation(() => {});
                await claimLocalData('user-1');
                const api = fakeApi();
                const engine = new SyncEngine({ apiClient: api });
                await studysetRepository.create(set('a'));
                if (kind === 'update') {
                    await engine.forceSync();
                    await studysetRepository.update('a', { title: 'mine' });
                }
                const send = api[`${kind}Studyset`];
                send.mockReset().mockRejectedValue(new HttpError(409, 'stale'));

                await engine.forceSync();
                await engine.forceSync();

                expect(send).toHaveBeenCalledTimes(1);
                expect(await getDatabase().studysets.get('a')).toMatchObject({
                    _syncStatus: 'failed',
                    title: kind === 'update' ? 'mine' : 'Set a',
                });
                vi.restoreAllMocks();
            }
        );
    });

    describe('lost responses (#644)', () => {
        // Follows the server's revision rules for one set's title. `next`
        // decides what happens to the next save: 'lose' stores it but loses
        // the answer, 'drop' never gets it, and an error is just answered.
        const fakeServer = () => {
            const stored = new Map<
                string,
                { title: string; revision: number }
            >();
            const sent: [kind: string, title: string, revision?: number][] = [];
            const payloads: Record<string, unknown>[] = [];
            const next: ('lose' | 'drop' | HttpError)[] = [];
            const timedOut = () =>
                new DOMException('timed out', 'TimeoutError');

            const save = (
                kind: 'create' | 'update',
                id: string,
                body: { title: string; revision?: number }
            ) => {
                sent.push([kind, body.title, body.revision]);
                payloads.push(body);
                const fate = next.shift();
                if (fate instanceof HttpError) throw fate;
                if (fate === 'drop') throw timedOut();

                const cur = stored.get(id);
                const changed = cur?.title !== body.title;
                const current =
                    kind === 'create'
                        ? !cur || cur.revision === 0
                        : cur?.revision === body.revision;
                if (changed && !current) throw new HttpError(409, 'stale');
                const revision = !cur ? 0 : cur.revision + (changed ? 1 : 0);
                stored.set(id, { title: body.title, revision });
                if (fate === 'lose') throw timedOut();
                return { studyset: { revision } };
            };
            const api = {
                ...fakeApi(),
                createStudyset: vi.fn(async (s: Studyset) =>
                    save('create', s.studysetUUID, s)
                ),
                updateStudyset: vi.fn(
                    async (id: UUID, updates: Record<string, unknown>) =>
                        save('update', id, updates as unknown as Studyset)
                ),
            };
            return { api, stored, sent, payloads, next };
        };

        const row = (id = 'a') => getDatabase().studysets.get(id);
        const edit = (title: string) =>
            studysetRepository.update('a', { title });

        // Set a, stored at revision 0 as "Set a", with an unsent edit "one".
        const editedSet = async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            await claimLocalData('user-1');
            const server = fakeServer();
            const engine = new SyncEngine({ apiClient: server.api });
            await studysetRepository.create(set('a'));
            await engine.forceSync();
            server.sent.length = 0;
            await edit('one');
            return { ...server, engine };
        };

        afterEach(() => {
            vi.restoreAllMocks();
        });

        it('settles an update whose answer was lost', async () => {
            const { engine, next, stored } = await editedSet();
            next.push('lose');
            await engine.forceSync();
            expect((await row())?._syncStatus).toBe('pending');

            await engine.forceSync();
            expect(await row()).toMatchObject({
                _syncStatus: 'synced',
                revision: 1,
            });
            expect(stored.get('a')).toEqual({ title: 'one', revision: 1 });
        });

        it('sends the lost update again before a newer edit', async () => {
            const { engine, next, sent, stored, payloads } = await editedSet();
            next.push('lose');
            await engine.forceSync();
            await edit('two');
            await engine.forceSync();

            expect((await row())?._syncStatus).toBe('synced');
            expect(stored.get('a')?.title).toBe('two');
            expect(sent).toEqual([
                ['update', 'one', 0],
                ['update', 'one', 0],
                ['update', 'two', 1],
            ]);
            expect(
                payloads.flatMap(Object.keys).filter((k) => k.startsWith('_'))
            ).toEqual([]);
        });

        it('sends a lost create again before a newer edit', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            await claimLocalData('user-1');
            const { api, next, sent, stored } = fakeServer();
            const engine = new SyncEngine({ apiClient: api });
            await studysetRepository.create(set('a'));
            next.push('lose');
            await engine.forceSync();
            await edit('two');
            await engine.forceSync();

            expect((await row())?._syncStatus).toBe('synced');
            expect(stored.get('a')?.title).toBe('two');
            expect(sent).toEqual([
                ['create', 'Set a', undefined],
                ['create', 'Set a', undefined],
                ['update', 'two', 0],
            ]);
        });

        it('sends a newer edit when the update never arrived', async () => {
            const { engine, next, stored } = await editedSet();
            next.push('drop');
            await engine.forceSync();
            await edit('two');
            await engine.forceSync();

            expect((await row())?._syncStatus).toBe('synced');
            expect(stored.get('a')?.title).toBe('two');
        });

        it('settles a set whose answer was lost twice, with an edit between', async () => {
            const { engine, next, stored } = await editedSet();
            next.push('lose');
            await engine.forceSync();
            await edit('two');
            next.push('lose');
            await engine.forceSync();
            await edit('three');
            await engine.forceSync();

            expect((await row())?._syncStatus).toBe('synced');
            expect(stored.get('a')?.title).toBe('three');
        });

        it('still fails a set changed elsewhere after the lost answer (#610)', async () => {
            const { engine, next, stored } = await editedSet();
            next.push('lose');
            await engine.forceSync();
            stored.set('a', { title: 'theirs', revision: 2 });
            await engine.forceSync();

            expect(await row()).toMatchObject({
                _syncStatus: 'failed',
                title: 'one',
            });
            expect(stored.get('a')?.title).toBe('theirs');
        });

        it('does not send a refused save again before the edit that fixes it', async () => {
            const { engine, next, sent } = await editedSet();
            next.push(new HttpError(403, 'refused'));
            await engine.forceSync();
            await edit('two');
            await engine.forceSync();

            expect((await row())?._syncStatus).toBe('synced');
            expect(sent.map(([, title]) => title)).toEqual(['one', 'two']);
        });

        it('keeps an edit made during its upload pending', async () => {
            const { engine, api, stored } = await editedSet();
            const send = api.updateStudyset.getMockImplementation()!;
            api.updateStudyset.mockImplementationOnce(async (id, updates) => {
                await edit('two');
                return send(id, updates);
            });
            await engine.forceSync();
            expect(await row()).toMatchObject({
                _syncStatus: 'pending',
                title: 'two',
                revision: 1,
            });

            await engine.forceSync();
            expect((await row())?._syncStatus).toBe('synced');
            expect(stored.get('a')?.title).toBe('two');
        });

        it.each([401, 500])(
            'remembers the lost save when sending it again gets a %s',
            async (code) => {
                const { engine, next, stored } = await editedSet();
                next.push('lose');
                await engine.forceSync();
                await edit('two');
                next.push(new HttpError(code, 'later'));
                await engine.forceSync();
                expect((await row())?._syncStatus).toBe('pending');

                await engine.forceSync();
                expect((await row())?._syncStatus).toBe('synced');
                expect(stored.get('a')?.title).toBe('two');
            }
        );

        it('does not create a set deleted while the pass waited', async () => {
            await claimLocalData('user-1');
            const { api, sent } = fakeServer();
            const engine = new SyncEngine({ apiClient: api });
            await studysetRepository.create(set('a'));
            await studysetRepository.create(set('b'));
            const send = api.createStudyset.getMockImplementation()!;
            api.createStudyset.mockImplementationOnce(async (studyset) => {
                await studysetRepository.delete('b');
                return send(studyset);
            });
            await engine.forceSync();

            expect(sent.map(([, title]) => title)).toEqual(['Set a']);
            expect(await row('b')).toBeUndefined();
        });
    });

    describe('queued deletes', () => {
        it('deletes a synced set once and leaves nothing pending (#296)', async () => {
            await claimLocalData('user-1');
            await studysetRepository.importFromServer([set('a')]);
            await studysetRepository.delete('a' as UUID);
            const api = fakeApi();
            const engine = new SyncEngine({ apiClient: api });

            await engine.forceSync();
            await engine.forceSync();

            expect(api.deleteStudyset).toHaveBeenCalledExactlyOnceWith('a');
            expect(api.updateStudyset).not.toHaveBeenCalled();
            expect(await pendingIds()).toEqual([]);
            expect(
                await studysetRepository.getById('a' as UUID)
            ).toBeUndefined();
            expect(await getDatabase().syncQueue.count()).toBe(0);
            expect(engine.getState().status).toBe('idle');
        });

        it('settles every set a bulk delete queued (#296)', async () => {
            await claimLocalData('user-1');
            await studysetRepository.importFromServer([set('a'), set('b')]);
            await studysetRepository.bulkDelete(['a', 'b'] as UUID[]);
            const api = fakeApi();
            const engine = new SyncEngine({ apiClient: api });

            await engine.forceSync();
            await engine.forceSync();

            expect(api.deleteStudyset).toHaveBeenCalledTimes(2);
            expect(api.updateStudyset).not.toHaveBeenCalled();
            expect(await studysetRepository.getAll()).toEqual([]);
            expect(await getDatabase().syncQueue.count()).toBe(0);
        });

        it('never sends a set as an update after the server refused its delete', async () => {
            await claimLocalData('user-1');
            await studysetRepository.importFromServer([set('a')]);
            await studysetRepository.delete('a' as UUID);
            const api = fakeApi();
            api.deleteStudyset.mockRejectedValue(new HttpError(409, 'no'));
            const engine = new SyncEngine({ apiClient: api, maxRetries: 3 });

            for (let pass = 0; pass < 6; pass++) await engine.forceSync();

            expect(api.deleteStudyset).toHaveBeenCalledTimes(4);
            expect(api.updateStudyset).not.toHaveBeenCalled();
            expect(
                (await studysetRepository.getById('a' as UUID))?._syncStatus
            ).toBe('failed');
            expect(await getDatabase().syncQueue.count()).toBe(0);
            expect(engine.getState().failedCount).toBe(1);
        });

        it('treats a 404 on a queued delete as already deleted', async () => {
            await claimLocalData('user-1');
            await studysetRepository.importFromServer([set('a')]);
            await studysetRepository.delete('a' as UUID);
            const api = fakeApi();
            api.deleteStudyset.mockRejectedValue(new HttpError(404, 'gone'));
            const engine = new SyncEngine({ apiClient: api });

            await engine.forceSync();

            expect(
                await studysetRepository.getById('a' as UUID)
            ).toBeUndefined();
            expect(await getDatabase().syncQueue.count()).toBe(0);
            expect(engine.getState().status).toBe('idle');
        });
    });
    describe('failures (#303)', () => {
        const pendingUpdates = async (...ids: string[]) => {
            await studysetRepository.importFromServer(ids.map(set));
            for (const id of ids) {
                await studysetRepository.update(id as UUID, {
                    title: `New ${id}`,
                });
            }
        };
        const pendingUser = async () => {
            await userRepository.importFromServer({
                ...DEFAULT_USER_DATA,
                userUUID: 'user-1',
            });
            await userRepository.updateMetadata('user-1', {
                defaultTheme: 'dark',
            });
        };
        const rejectFor = (id: string, error: unknown) => (uuid: UUID) =>
            uuid === id ? Promise.reject(error) : Promise.resolve({});

        it('syncs the other sets and the user when one update fails', async () => {
            await claimLocalData('user-1');
            await pendingUpdates('a', 'b', 'c');
            await pendingUser();
            const api = fakeApi();
            api.updateStudyset.mockImplementation(
                rejectFor('b', new HttpError(400, 'bad'))
            );
            const engine = new SyncEngine({ apiClient: api });

            await engine.forceSync();

            expect(api.updateStudyset.mock.calls.map((c) => c[0])).toEqual([
                'a',
                'b',
                'c',
            ]);
            expect(api.updateUserMetadata).toHaveBeenCalledOnce();
            expect(await pendingIds()).toEqual(['b']);
            expect(engine.getState().status).toBe('error');
            expect(engine.getState().error).toBe('bad');
        });

        it('a failing queued delete does not block set or user sync', async () => {
            await claimLocalData('user-1');
            await studysetRepository.importFromServer([set('a'), set('b')]);
            await studysetRepository.delete('a' as UUID);
            await studysetRepository.update('b' as UUID, { title: 'New b' });
            await pendingUser();
            const api = fakeApi();
            api.deleteStudyset.mockRejectedValue(new HttpError(503, 'paused'));
            const engine = new SyncEngine({ apiClient: api });

            await engine.forceSync();

            expect(api.updateStudyset).toHaveBeenCalledExactlyOnceWith(
                'b',
                expect.anything()
            );
            expect(api.updateUserMetadata).toHaveBeenCalledOnce();
            expect(await studysetRepository.getById('a' as UUID)).toBeDefined();
            const queue = await getDatabase().syncQueue.toArray();
            expect(queue.map((q) => [q.entityId, q.retryCount])).toEqual([
                ['a', 0],
            ]);
        });

        it('a failing create does not block an update', async () => {
            await claimLocalData('user-1');
            await studysetRepository.create(set('x'));
            await pendingUpdates('y');
            const api = fakeApi();
            api.createStudyset.mockRejectedValue(new HttpError(400, 'bad'));
            const engine = new SyncEngine({ apiClient: api });

            await engine.forceSync();

            expect(api.updateStudyset).toHaveBeenCalledExactlyOnceWith(
                'y',
                expect.anything()
            );
            expect(await pendingIds()).toEqual(['x']);
        });

        it('stops retrying a set the server keeps rejecting', async () => {
            await claimLocalData('user-1');
            await pendingUpdates('a', 'b');
            const api = fakeApi();
            api.updateStudyset.mockImplementation(
                rejectFor('b', new HttpError(400, 'bad'))
            );
            const engine = new SyncEngine({ apiClient: api, maxRetries: 3 });

            for (let pass = 0; pass < 4; pass++) await engine.forceSync();

            expect(
                (await studysetRepository.getById('b' as UUID))?._syncStatus
            ).toBe('failed');
            expect(engine.getState().failedCount).toBe(1);
            expect(engine.getState().pendingCount).toBe(0);

            const callsForB = () =>
                api.updateStudyset.mock.calls.filter((c) => c[0] === 'b')
                    .length;
            const before = callsForB();
            await engine.forceSync();
            expect(callsForB()).toBe(before);

            await studysetRepository.update('b' as UUID, { title: 'fixed' });
            const revived = await studysetRepository.getById('b' as UUID);
            expect(revived?._syncStatus).toBe('pending');
            expect(revived?._syncAttempts).toBe(0);
            await engine.forceSync();
            expect(callsForB()).toBe(before + 1);
        });

        it('a local edit resets the rejection count of a still-pending set', async () => {
            await claimLocalData('user-1');
            await pendingUpdates('b');
            const api = fakeApi();
            api.updateStudyset.mockRejectedValue(new HttpError(400, 'bad'));
            const engine = new SyncEngine({ apiClient: api });

            await engine.forceSync();
            await engine.forceSync();
            let row = await studysetRepository.getById('b' as UUID);
            expect(row?._syncAttempts).toBe(2);
            expect(row?._syncStatus).toBe('pending');

            await studysetRepository.update('b' as UUID, { title: 'again' });
            row = await studysetRepository.getById('b' as UUID);
            expect(row?._syncAttempts).toBe(0);
            expect(row?._syncStatus).toBe('pending');
        });

        it('recordRejection ignores a row that is gone', async () => {
            await expect(
                studysetRepository.recordRejection('missing' as UUID, 3)
            ).resolves.toBeUndefined();
        });

        it('never retires a set that only fails with 503s, 403s or network errors', async () => {
            await claimLocalData('user-1');
            await pendingUpdates('b', 'c', 'd');
            const api = fakeApi();
            const errors: Record<string, unknown> = {
                b: new HttpError(503, 'paused'),
                c: new TypeError('Failed to fetch'),
                d: new HttpError(403, 'Forbidden'),
            };
            api.updateStudyset.mockImplementation((uuid: UUID) =>
                Promise.reject(errors[uuid])
            );
            const engine = new SyncEngine({ apiClient: api });

            for (let pass = 0; pass < 10; pass++) await engine.forceSync();

            for (const id of ['b', 'c', 'd']) {
                const row = await studysetRepository.getById(id as UUID);
                expect({
                    id,
                    status: row?._syncStatus,
                    attempts: row?._syncAttempts ?? 0,
                }).toEqual({ id, status: 'pending', attempts: 0 });
            }
            expect(engine.getState().failedCount).toBe(0);

            api.updateStudyset.mockResolvedValue({});
            await engine.forceSync();
            expect(await pendingIds()).toEqual([]);
        });

        it('sends no sync metadata to the server', async () => {
            await claimLocalData('user-1');
            await studysetRepository.create(set('x'));
            await pendingUpdates('y');
            const api = fakeApi();
            api.createStudyset.mockRejectedValueOnce(new HttpError(400, 'bad'));
            api.updateStudyset.mockRejectedValueOnce(new HttpError(400, 'bad'));
            const engine = new SyncEngine({ apiClient: api });

            await engine.forceSync();
            await engine.forceSync();

            const payloads = [
                ...api.createStudyset.mock.calls.map((c) => c[0]),
                ...api.updateStudyset.mock.calls.map((c) => c[1]),
            ];
            expect(payloads).toHaveLength(4);
            for (const payload of payloads) {
                expect(
                    Object.keys(payload).filter((k) => k.startsWith('_'))
                ).toEqual([]);
            }
        });
    });
});

describe('isRetryableSyncError', () => {
    const httpRows = (statuses: number[], retryable: boolean) =>
        statuses.map((status): [string, boolean, unknown] => [
            `HTTP ${status}`,
            retryable,
            new HttpError(status, 'm'),
        ]);
    const rows: [string, boolean, unknown][] = [
        ['a network error', true, new TypeError('Failed to fetch')],
        ['an unknown error', true, new Error('x')],
        ...httpRows([500, 502, 503, 401, 403, 408, 429], true),
        ...httpRows([400, 404, 409, 422], false),
    ];

    it.each(rows)('%s is retryable: %s', (_label, expected, error) => {
        expect(isRetryableSyncError(error)).toBe(expected);
    });
});
