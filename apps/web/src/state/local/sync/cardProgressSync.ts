import {
    CARD_PROGRESS_PUSH_RESETS_MAX,
    CARD_PROGRESS_PUSH_ROWS_MAX,
    type CardProgressChanges,
    type CardProgressPush,
    type CardProgressPushResult,
    type CardProgressRejectReason,
    type CardProgressWire,
    compareProgress,
} from '@quizaroni/shared-types';
import { migrateProgressToFsrs } from 'shared/utilities/srs';
import { syncApiClient } from '../api/syncApiClient';
import { notifyCardProgressChanged } from '../cardProgressChanges';
import { getDatabase, type LocalCardProgress } from '../db';
import { getClaimedOwner, isClaimCurrent } from '../owner';
import {
    cardProgressRepository,
    nextModifiedStamp,
} from '../repositories/CardProgressRepository';

// Card review history sync (#289). Each device pushes its pending rows and
// set resets, and pulls what other devices changed since its cursor. The
// latest review wins per card, on both sides (compareProgress).

export type CardProgressApi = {
    push: (batch: CardProgressPush) => Promise<CardProgressPushResult>;
    changes: (since: number) => Promise<CardProgressChanges>;
};

// How long a finished pull counts as fresh. Other devices may have added
// reviews since, so after this the next pass or grade pulls again (#614).
export const CARD_PROGRESS_PULL_INTERVAL_MS = 60_000;
// The least time between automatic pulls, so switching tabs quickly doesn't
// flood the server. A grade ignores it: it needs the latest schedule.
export const CARD_PROGRESS_PULL_GAP_MS = 10_000;
// How long a grade waits for a fresh pull before saving anyway.
export const CARD_PROGRESS_PULL_WAIT_MS = 10_000;
// After a wait that failed or timed out, grades save without waiting for this
// long, so a down server doesn't hold up every grade. SyncEngine keeps retrying.
export const CARD_PROGRESS_PULL_RETRY_MS = 60_000;

// Bounds on loops against a server that keeps answering.
const MAX_PUSH_ROUNDS = 1000;
const MAX_PULL_PAGES = 1000;

const defaultApi = (): CardProgressApi => ({
    push: (batch) => syncApiClient.pushCardProgress(batch),
    changes: (since) => syncApiClient.getCardProgressChanges(since),
});

export const cardProgressCursorKey = (userUUID: string): string =>
    `cardProgressSeq:${userUUID}`;

// Thrown inside a run once the data it started for is no longer claimed
// (sign-out, another account, a wipe). The run then ends without writing.
class ClaimLost extends Error {}

const claimOk = (owner: string) =>
    isClaimCurrent() && getClaimedOwner() === owner;

function assertClaim(owner: string): void {
    if (!claimOk(owner)) throw new ClaimLost();
}

// One run at a time, so SyncEngine, the sign-out flush and the claim pull
// never send or write over each other.
let chain: Promise<unknown> = Promise.resolve();

function locked(fn: (owner: string) => Promise<void>): Promise<void> {
    const body = async () => {
        if (!isClaimCurrent() || !navigator.onLine) return;
        const owner = getClaimedOwner();
        if (!owner) return;
        try {
            await fn(owner);
        } catch (error) {
            if (!(error instanceof ClaimLost)) throw error;
        }
    };
    const run = chain.then(body, body);
    chain = run.catch(() => {});
    return run;
}

// The 12 wire fields only, so keys left from SM-2 or an import never reach
// the server's strict schema.
function toWire(row: LocalCardProgress): CardProgressWire {
    const p = migrateProgressToFsrs(row);
    return {
        cardUUID: p.cardUUID,
        studysetUUID: row.studysetUUID ?? '',
        lastStudied: p.lastStudied,
        nextReview: p.nextReview,
        stability: p.stability,
        difficulty: p.difficulty,
        state: p.state,
        reps: p.reps,
        lapses: p.lapses,
        scheduledDays: p.scheduledDays,
        learningSteps: p.learningSteps,
        masteryLevel: p.masteryLevel,
    };
}

const synced = (row: CardProgressWire): LocalCardProgress => ({
    ...row,
    _syncStatus: 'synced',
    _lastModified: nextModifiedStamp(),
});

async function pushLoop(
    push: CardProgressApi['push'],
    owner: string
): Promise<void> {
    const db = getDatabase();
    // A reset queued for another account must never delete this one's history.
    await db.transaction('rw', db.cardProgressResets, async () => {
        assertClaim(owner);
        await db.cardProgressResets
            .filter((r) => r.userId !== undefined && r.userId !== owner)
            .delete();
    });
    for (let round = 0; round < MAX_PUSH_ROUNDS; round++) {
        assertClaim(owner);
        const [rows, resets] = await Promise.all([
            cardProgressRepository.getPending(CARD_PROGRESS_PUSH_ROWS_MAX),
            cardProgressRepository.getPendingResets(
                CARD_PROGRESS_PUSH_RESETS_MAX
            ),
        ]);
        if (rows.length === 0 && resets.length === 0) return;

        const result = await push({
            rows: rows.map(toWire),
            resets: resets.map(({ studysetUUID, resetAt }) => ({
                studysetUUID,
                resetAt,
            })),
        });

        const refused = result.rejected.filter((r) => r.reason !== 'reset');
        if (refused.length > 0) {
            console.warn('The server refused card progress', refused);
        }
        const rowReasons = new Map<string, CardProgressRejectReason>();
        for (const r of result.rejected) {
            if (r.kind === 'row') rowReasons.set(r.id, r.reason);
        }

        let settled = 0;
        let changedInFlight = 0;
        let changed = false;
        await db.transaction(
            'rw',
            [db.cardProgress, db.cardProgressResets],
            async () => {
                assertClaim(owner);
                for (const sent of rows) {
                    const cur = await db.cardProgress.get(sent.cardUUID);
                    if (!cur) continue;
                    // A grade written while this push was in flight stays
                    // pending for the next round.
                    if (cur._lastModified !== sent._lastModified) {
                        changedInFlight++;
                        continue;
                    }
                    settled++;
                    if (rowReasons.get(sent.cardUUID) === 'reset') {
                        await db.cardProgress.delete(sent.cardUUID);
                        changed = true;
                    } else {
                        // Rows refused as invalid or too many can never
                        // succeed; left pending they'd block sign-out forever.
                        await db.cardProgress.update(sent.cardUUID, {
                            _syncStatus: 'synced',
                        });
                    }
                }
                for (const sent of resets) {
                    const cur = await db.cardProgressResets.get(
                        sent.studysetUUID
                    );
                    if (!cur) continue;
                    if (cur.resetAt !== sent.resetAt) {
                        changedInFlight++;
                        continue;
                    }
                    settled++;
                    await db.cardProgressResets.delete(sent.studysetUUID);
                }
                for (const newer of result.newer) {
                    const cur = await db.cardProgress.get(newer.cardUUID);
                    if (!cur || compareProgress(newer, cur) <= 0) continue;
                    await db.cardProgress.put(synced(newer));
                    changed = true;
                }
            }
        );
        if (changed) notifyCardProgressChanged();
        if (settled === 0 && changedInFlight === 0) return;
    }
}

async function applyPage(
    page: CardProgressChanges,
    since: number,
    owner: string
): Promise<void> {
    const db = getDatabase();
    const key = cardProgressCursorKey(owner);
    let changed = false;
    await db.transaction(
        'rw',
        [
            db.cardProgress,
            db.cardProgressResets,
            db.syncMeta,
            db.pendingGrades,
        ],
        async () => {
            assertClaim(owner);
            // The cursor moved under this page: a wipe and re-claim, or
            // another tab's pull. Writing it would skip rows.
            if (((await db.syncMeta.get(key))?.value ?? 0) !== since) {
                throw new ClaimLost();
            }
            const entries = [
                ...page.resets.map((reset) => ({ seq: reset.seq, reset })),
                ...page.rows.map((row) => ({ seq: row.seq, row })),
            ].sort((a, b) => a.seq - b.seq);
            for (const entry of entries) {
                if ('reset' in entry) {
                    const { studysetUUID, resetAt } = entry.reset;
                    const cutoff = Date.parse(resetAt);
                    const deleted = await db.cardProgress
                        .where('studysetUUID')
                        .equals(studysetUUID)
                        .filter((p) => Date.parse(p.lastStudied) <= cutoff)
                        .delete();
                    if (deleted > 0) changed = true;
                    await db.pendingGrades
                        .where('studysetUUID')
                        .equals(studysetUUID)
                        .filter((g) => Date.parse(g.gradedAt) <= cutoff)
                        .delete();
                    continue;
                }
                const { seq: _seq, ...row } = entry.row;
                const pendingReset = await db.cardProgressResets.get(
                    row.studysetUUID
                );
                if (
                    pendingReset &&
                    Date.parse(pendingReset.resetAt) >=
                        Date.parse(row.lastStudied)
                ) {
                    continue;
                }
                const cur = await db.cardProgress.get(row.cardUUID);
                if (cur && compareProgress(row, cur) <= 0) continue;
                await db.cardProgress.put(synced(row));
                changed = true;
            }
            await db.syncMeta.put({ key, value: page.next });
        }
    );
    if (changed) notifyCardProgressChanged();
}

// Goes up each time the page is returned to or comes back online, so a pull
// that started before then doesn't count as fresh.
let returns = 0;
let pulled: { owner: string; at: number; returns: number } | null = null;
let lastAttempt: { owner: string; at: number } | null = null;
// The cursor after this tab's last pull. Another tab's pull moves the stored
// one without telling this tab's counts.
let seen: { owner: string; cursor: number } | null = null;
let noWait: { owner: string; until: number } | null = null;
let inFlightPull: Promise<void> | null = null;

// Absolute, so a clock set back can't keep a pull fresh for hours.
const within = (at: number, ms: number) => Math.abs(Date.now() - at) < ms;

async function pullLoop(api: CardProgressApi, owner: string): Promise<void> {
    // A reset or grade not yet uploaded must not be undone by the pull, so
    // a failed push skips it.
    await pushLoop(api.push, owner);
    const started = { owner, at: Date.now(), returns };
    // Only grades made before this pull may build on what it brings.
    const lastGrade = await cardProgressRepository.lastPendingGradeId();
    const db = getDatabase();
    const key = cardProgressCursorKey(owner);
    let since = (await db.syncMeta.get(key))?.value ?? 0;
    if (seen?.owner === owner && seen.cursor !== since) {
        notifyCardProgressChanged();
    }
    for (let n = 0; n < MAX_PULL_PAGES; n++) {
        assertClaim(owner);
        const page = await api.changes(since);
        if (page.latest < since) {
            // The server lost data (a restore): start over, and re-send every
            // local row so it gets back what it lost.
            const from = since;
            await db.transaction(
                'rw',
                [db.cardProgress, db.syncMeta],
                async () => {
                    assertClaim(owner);
                    if (((await db.syncMeta.get(key))?.value ?? 0) !== from) {
                        throw new ClaimLost();
                    }
                    await db.cardProgress
                        .toCollection()
                        .modify({ _syncStatus: 'pending' });
                    await db.syncMeta.delete(key);
                }
            );
            since = 0;
            continue;
        }
        await applyPage(page, since, owner);
        since = page.next;
        if (!page.more) break;
    }
    // Grades left by a closed page or a failed pull (#643).
    assertClaim(owner);
    if (lastGrade > 0) {
        try {
            await cardProgressRepository.applyPendingGrades(lastGrade);
        } catch (error) {
            // They stay stored for the next pull.
            console.error('Could not apply stored grades', error);
        }
    }
    if (claimOk(owner)) {
        pulled = started;
        seen = { owner, cursor: since };
        noWait = null;
    }
}

// Uploads pending rows and resets. Rejects when an upload fails; the rows
// stay pending.
export function pushPendingCardProgress(
    push: CardProgressApi['push'] = defaultApi().push
): Promise<void> {
    return locked((owner) => pushLoop(push, owner));
}

// Pushes, then pulls every page since the cursor. Rejects on failure.
export function pullCardProgress(
    api: CardProgressApi = defaultApi()
): Promise<void> {
    const claimed = getClaimedOwner();
    if (claimed) lastAttempt = { owner: claimed, at: Date.now() };
    const run = locked((owner) => pullLoop(api, owner));
    inFlightPull = run;
    const clear = () => {
        if (inFlightPull === run) inFlightPull = null;
    };
    run.then(clear, clear);
    return run;
}

// For pages that show how far someone has got. Resolves to whether this device
// now has the account's progress. Offline it does, as far as anyone can tell.
export async function loadCardProgress(
    opts: { api?: CardProgressApi; timeoutMs?: number } = {}
): Promise<boolean> {
    const timeoutMs = opts.timeoutMs ?? CARD_PROGRESS_PULL_WAIT_MS;
    const deadline = Date.now() + timeoutMs;
    // A page opened directly renders before the account claims its data, and
    // nothing can be pulled until then.
    while (navigator.onLine && !isClaimCurrent() && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    // Switching tabs during a pull makes its result count as old, so it takes
    // another one.
    let before: number;
    do {
        before = returns;
        await ensureCardProgressPulled(opts);
    } while (
        returns !== before &&
        !isCardProgressFresh() &&
        Date.now() < deadline
    );
    return !navigator.onLine || isCardProgressFresh();
}

// For callers that don't await: never rejects.
export function flushCardProgress(): Promise<void> {
    return pushPendingCardProgress().catch(() => {});
}

// Whether the last pull for the current claim is recent enough to grade on.
export function isCardProgressFresh(): boolean {
    return (
        isClaimCurrent() &&
        pulled !== null &&
        pulled.owner === getClaimedOwner() &&
        pulled.returns === returns &&
        within(pulled.at, CARD_PROGRESS_PULL_INTERVAL_MS)
    );
}

// Whether SyncEngine should pull now. A hidden page waits until it's shown.
export function isCardProgressPullDue(): boolean {
    return (
        isClaimCurrent() &&
        !document.hidden &&
        inFlightPull === null &&
        !isCardProgressFresh() &&
        !(
            lastAttempt?.owner === getClaimedOwner() &&
            within(lastAttempt.at, CARD_PROGRESS_PULL_GAP_MS)
        )
    );
}

// For when the user may have studied on another device in the meantime.
export function markCardProgressStale(): void {
    returns++;
    noWait = null;
}

// Waits for a fresh pull, starting one if needed, so a grade builds on the
// latest FSRS state on the server instead of replacing a newer review.
// Gives up after timeoutMs, then skips waiting for CARD_PROGRESS_PULL_RETRY_MS.
// Never rejects.
export async function ensureCardProgressPulled(
    opts: { api?: CardProgressApi; timeoutMs?: number } = {}
): Promise<void> {
    const owner = getClaimedOwner();
    if (
        !owner ||
        !isClaimCurrent() ||
        !navigator.onLine ||
        isCardProgressFresh() ||
        (noWait?.owner === owner && Date.now() < noWait.until)
    ) {
        return;
    }
    const pull = (async () => {
        // One already on its way may have started before the page was
        // returned to, so it's only enough if the result is fresh.
        if (inFlightPull) await inFlightPull.catch(() => {});
        if (!isCardProgressFresh()) {
            await (inFlightPull ?? pullCardProgress(opts.api));
        }
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(
            () => resolve('timeout'),
            opts.timeoutMs ?? CARD_PROGRESS_PULL_WAIT_MS
        );
    });
    const outcome = await Promise.race([
        pull.then(
            () => 'done' as const,
            () => 'failed' as const
        ),
        timeout,
    ]);
    clearTimeout(timer);
    if (outcome !== 'done') {
        noWait = { owner, until: Date.now() + CARD_PROGRESS_PULL_RETRY_MS };
    }
}
