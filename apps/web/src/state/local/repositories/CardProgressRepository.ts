import { compareProgress } from '@quizaroni/shared-types';
import { notifyCardProgressChanged } from '../cardProgressChanges';
import {
    getDatabase,
    type LocalCardProgress,
    type LocalCardProgressReset,
    type PendingGrade,
} from '../db';
import {
    getClaimedOwner,
    isOwnerSuperseded,
    resetOwner,
    storedOwnerId,
} from '../owner';
import type { CardProgress, Studyset, UUID } from 'shared/types';
import {
    masteryLevelOf,
    migrateProgressToFsrs,
    newProgress,
    reviewCard,
    type LegacySm2Progress,
    type MasteryLevel,
} from 'shared/utilities/srs';

const LEGACY_KEY = 'study-session-storage';
const MIGRATION_FLAG = 'srs-progress-migrated-v1';

let lastStamp = 0;

// _lastModified for a progress write. Strictly increasing within a tab, so the
// sync's compare-and-set can tell two writes in the same millisecond apart.
export function nextModifiedStamp(): number {
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    return lastStamp;
}

const pendingRow = (
    progress: CardProgress,
    studysetUUID: UUID
): LocalCardProgress => ({
    ...progress,
    studysetUUID,
    _syncStatus: 'pending',
    _lastModified: nextModifiedStamp(),
});

// The library is only loosely validated, so malformed cards are skipped.
const cardIdsOf = (cards: readonly unknown[]): Set<UUID> => {
    const ids = new Set<UUID>();
    for (const card of cards) {
        const cardUUID = (card as { cardUUID?: unknown } | null)?.cardUUID;
        if (typeof cardUUID === 'string') ids.add(cardUUID);
    }
    return ids;
};

export type StudyStats = {
    studied: number;
    due: number;
    /** ISO times, null when nothing has been studied. */
    lastStudied: string | null;
    nextReview: string | null;
};

// Repository for FSRS card progress - always hits local Dexie DB. Writes are
// marked pending until sync/cardProgressSync uploads them (#289).
export class CardProgressRepository {
    private db = getDatabase();
    private migrated = false;

    // ===== Read =====

    async getByCard(cardUUID: UUID): Promise<LocalCardProgress | undefined> {
        await this.ensureMigrated();
        return await this.db.cardProgress.get(cardUUID);
    }

    async getAllForStudyset(studysetUUID: UUID): Promise<LocalCardProgress[]> {
        await this.ensureMigrated();
        return await this.db.cardProgress
            .where('studysetUUID')
            .equals(studysetUUID)
            .toArray();
    }

    // What Review needs for a set (#428): the cards due by `now`, most overdue
    // first, and every card with a progress row here, i.e. studied at least
    // once.
    async getReviewState(
        studysetUUID: UUID,
        now: Date = new Date()
    ): Promise<{
        due: Set<UUID>;
        studied: Set<UUID>;
        upcoming: Map<UUID, string>;
    }> {
        const rows = await this.getAllForStudyset(studysetUUID);
        const nowIso = now.toISOString();
        const due = rows
            .filter(({ nextReview }) => nextReview <= nowIso)
            .sort((a, b) => (a.nextReview < b.nextReview ? -1 : 1));
        return {
            due: new Set(due.map(({ cardUUID }) => cardUUID)),
            studied: new Set(rows.map(({ cardUUID }) => cardUUID)),
            upcoming: new Map(
                rows
                    .filter(({ nextReview }) => !(nextReview <= nowIso))
                    .map(({ cardUUID, nextReview }) => [cardUUID, nextReview])
            ),
        };
    }

    // Mastery of each studied card in a set, for the set page (#429). Cards
    // with no row here are new.
    async getMasteryForStudyset(
        studysetUUID: UUID
    ): Promise<Map<UUID, MasteryLevel>> {
        const rows = await this.getAllForStudyset(studysetUUID);
        return new Map(rows.map((row) => [row.cardUUID, masteryLevelOf(row)]));
    }

    // Due counts for the given library. Progress rows for sets or cards that
    // are no longer in it are skipped. Sets come out ordered by their most
    // overdue card, because the query walks the nextReview index.
    async getDueCountsBySet(
        studysets: readonly Pick<Studyset, 'studysetUUID' | 'cards'>[],
        now: Date = new Date()
    ): Promise<Map<UUID, number>> {
        await this.ensureMigrated();
        const cardsBySet = new Map<UUID, Set<UUID>>();
        for (const { studysetUUID, cards } of studysets) {
            cardsBySet.set(studysetUUID, cardIdsOf(cards));
        }

        const due = await this.db.cardProgress
            .where('nextReview')
            .belowOrEqual(now.toISOString())
            .toArray();
        const counts = new Map<UUID, number>();
        for (const { cardUUID, studysetUUID } of due) {
            if (!cardsBySet.get(studysetUUID)?.has(cardUUID)) continue;
            counts.set(studysetUUID, (counts.get(studysetUUID) ?? 0) + 1);
        }
        return counts;
    }

    // How far each of these sets has been studied, counting only cards still in
    // it. Every set gets an entry.
    async getStudyStats(
        studysets: readonly Pick<Studyset, 'studysetUUID' | 'cards'>[],
        now: Date = new Date()
    ): Promise<Map<UUID, StudyStats>> {
        await this.ensureMigrated();
        const nowIso = now.toISOString();
        const stats = new Map<UUID, StudyStats>();
        const cardsBySet = new Map<UUID, Set<UUID>>();
        for (const { studysetUUID, cards } of studysets) {
            stats.set(studysetUUID, {
                studied: 0,
                due: 0,
                lastStudied: null,
                nextReview: null,
            });
            cardsBySet.set(studysetUUID, cardIdsOf(cards));
        }
        const rows = await this.db.cardProgress
            .where('studysetUUID')
            .anyOf([...stats.keys()])
            .toArray();
        for (const {
            cardUUID,
            studysetUUID,
            nextReview,
            lastStudied,
        } of rows) {
            const entry = stats.get(studysetUUID);
            if (!entry || !cardsBySet.get(studysetUUID)?.has(cardUUID))
                continue;
            entry.studied += 1;
            if (nextReview <= nowIso) entry.due += 1;
            if (!entry.nextReview || nextReview < entry.nextReview) {
                entry.nextReview = nextReview;
            }
            if (!entry.lastStudied || lastStudied > entry.lastStudied) {
                entry.lastStudied = lastStudied;
            }
        }
        return stats;
    }

    // Latest lastStudied per set, in epoch ms. Legacy rows with no set and
    // timestamps that don't parse are skipped.
    async getLastStudiedBySet(): Promise<Map<UUID, number>> {
        await this.ensureMigrated();
        const rows = await this.db.cardProgress.toArray();
        const latest = new Map<UUID, number>();
        for (const { studysetUUID, lastStudied } of rows) {
            if (!studysetUUID) continue;
            const time = Date.parse(lastStudied);
            if (!Number.isFinite(time)) continue;
            if (time > (latest.get(studysetUUID) ?? -Infinity)) {
                latest.set(studysetUUID, time);
            }
        }
        return latest;
    }

    // ===== Write =====

    async upsert(
        progress: CardProgress,
        studysetUUID: UUID
    ): Promise<LocalCardProgress> {
        await this.ensureMigrated();
        const local = pendingRow(progress, studysetUUID);
        await this.db.cardProgress.put(local);
        notifyCardProgressChanged();
        return local;
    }

    // Adds a set's progress from elsewhere, such as an Anki schedule, with one
    // notification. The latest review of a card wins, as in sync.
    async bulkUpsert(
        progress: readonly CardProgress[],
        studysetUUID: UUID
    ): Promise<void> {
        if (progress.length === 0) return;
        await this.ensureMigrated();
        const { cardProgress } = this.db;
        const changed = await this.db.transaction(
            'rw',
            cardProgress,
            async () => {
                if (isOwnerSuperseded()) return false;
                const current = await cardProgress.bulkGet(
                    progress.map(({ cardUUID }) => cardUUID)
                );
                const rows = progress
                    .filter((row, index) => {
                        const existing = current[index];
                        return !existing || compareProgress(row, existing) > 0;
                    })
                    .map((row) => pendingRow(row, studysetUUID));
                await cardProgress.bulkPut(rows);
                return rows.length > 0;
            }
        );
        if (changed) notifyCardProgressChanged();
    }

    // Stores a grade until it can be applied (#643). Nothing is awaited before
    // the add, so the account and the order are those at the time of grading.
    async addPendingGrade(
        input: Omit<PendingGrade, 'id' | 'userId'>
    ): Promise<number> {
        if (isOwnerSuperseded()) return 0;
        return await this.db.pendingGrades.add({
            ...input,
            userId: getClaimedOwner() ?? storedOwnerId() ?? '',
        });
    }

    // 0 when no grade is stored.
    async lastPendingGradeId(): Promise<number> {
        return (await this.db.pendingGrades.toCollection().last())?.id ?? 0;
    }

    // Applies the stored grades up to an id, oldest first, each on its card's
    // current row. The same transaction deletes them, so two tabs can't apply
    // one twice. Pass `cardUUID` unless a pull has just finished: other cards'
    // grades may still need one.
    async applyPendingGrades(upTo: number, cardUUID?: UUID): Promise<void> {
        await this.ensureMigrated();
        const { cardProgress, pendingGrades } = this.db;
        const changed = await this.db.transaction(
            'rw',
            [cardProgress, pendingGrades],
            async () => {
                const owner = storedOwnerId() ?? getClaimedOwner() ?? '';
                const stored = await pendingGrades
                    .where('id')
                    .belowOrEqual(upTo)
                    .toArray();
                let applied = false;
                for (const pending of stored) {
                    if (cardUUID && pending.cardUUID !== cardUUID) continue;
                    if (pending.userId === '' || pending.userId === owner) {
                        const next = this.gradedRow(
                            pending,
                            await cardProgress.get(pending.cardUUID)
                        );
                        if (next) {
                            await cardProgress.put(next);
                            applied = true;
                        }
                    }
                    await pendingGrades.delete(pending.id);
                }
                return applied;
            }
        );
        if (changed) notifyCardProgressChanged();
    }

    // The card's row after a stored grade, or null when the grade is dropped.
    private gradedRow(
        { cardUUID, studysetUUID, grade, gradedAt }: PendingGrade,
        current: LocalCardProgress | undefined
    ): LocalCardProgress | null {
        // The latest review wins, as in sync (compareProgress). Rows not yet
        // uploaded, or dated in the future, only look newer because a clock
        // was wrong, and would otherwise drop every grade until then.
        const studiedAt = Date.parse(current?.lastStudied ?? '');
        if (
            current?._syncStatus === 'synced' &&
            studiedAt > Date.parse(gradedAt) &&
            studiedAt <= Date.now()
        ) {
            return null;
        }
        try {
            const at = new Date(gradedAt);
            const prev = current ?? newProgress(cardUUID, at);
            return pendingRow(reviewCard(prev, grade, at), studysetUUID);
        } catch (error) {
            // Kept, it would fail on every pull and count as unsynced forever.
            console.error('Dropped a grade that could not be applied', error);
            return null;
        }
    }

    // Starts a set's progress over (#430). An empty id would match the
    // legacy rows that have no set, so it deletes nothing. The reset is also
    // queued for the account the data belongs to, even before the claim (an
    // offline reload), so other devices drop the set's progress too. A
    // signed-out reset stays local: the device was wiped at sign-out, so it
    // only saw signed-out reviews, and it mustn't delete the account's history
    // when that account signs back in.
    async deleteForStudyset(studysetUUID: UUID): Promise<number> {
        if (!studysetUUID || isOwnerSuperseded()) return 0;
        await this.ensureMigrated();
        const deleted = await this.db.transaction(
            'rw',
            [
                this.db.cardProgress,
                this.db.cardProgressResets,
                this.db.pendingGrades,
            ],
            async () => {
                if (isOwnerSuperseded()) return null;
                // Applied later, a stored grade would bring the set back.
                await this.db.pendingGrades
                    .where('studysetUUID')
                    .equals(studysetUUID)
                    .delete();
                const count = await this.db.cardProgress
                    .where('studysetUUID')
                    .equals(studysetUUID)
                    .delete();
                const userId = resetOwner();
                if (userId) {
                    await this.db.cardProgressResets.put({
                        studysetUUID,
                        resetAt: new Date().toISOString(),
                        userId,
                    });
                }
                return count;
            }
        );
        if (deleted === null) return 0;
        notifyCardProgressChanged();
        return deleted;
    }

    // ===== Sync =====

    async getPending(limit: number): Promise<LocalCardProgress[]> {
        await this.ensureMigrated();
        return await this.db.cardProgress
            .where('_syncStatus')
            .equals('pending')
            .limit(limit)
            .toArray();
    }

    async getPendingResets(limit: number): Promise<LocalCardProgressReset[]> {
        return await this.db.cardProgressResets.limit(limit).toArray();
    }

    // ===== Migration (one-time, lazy, idempotent) =====

    private async ensureMigrated(): Promise<void> {
        if (this.migrated) return;
        this.migrated = true;

        if (
            typeof localStorage === 'undefined' ||
            localStorage.getItem(MIGRATION_FLAG)
        ) {
            return;
        }

        try {
            const raw = localStorage.getItem(LEGACY_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                // zustand persist shape: { state: { cardProgress: [[uuid, progress], ...] } }
                const entries: [string, LegacySm2Progress][] =
                    parsed?.state?.cardProgress ?? [];
                const rows: LocalCardProgress[] = entries
                    .map(([, p]) => p)
                    .filter((p) => p && p.cardUUID)
                    .map((p) =>
                        migrateProgressToFsrs({
                            ...p,
                            // studysetUUID was not tracked in the legacy Map; mark unknown.
                            studysetUUID: '',
                            _syncStatus: 'pending' as const,
                            _lastModified: nextModifiedStamp(),
                        })
                    );
                if (rows.length > 0) {
                    await this.db.cardProgress.bulkPut(rows);
                }
            }
        } catch {
            // Corrupt legacy data is non-fatal; skip migration.
        } finally {
            localStorage.setItem(MIGRATION_FLAG, '1');
        }
    }
}

// Singleton instance
export const cardProgressRepository = new CardProgressRepository();
