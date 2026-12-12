// Card review history (FSRS) sync (#289). The server keeps one row per user
// and card; the latest review wins.
export const CARD_PROGRESS_PUSH_ROWS_MAX = 500;
export const CARD_PROGRESS_PUSH_RESETS_MAX = 100;
export const CARD_PROGRESS_PAGE_MAX = 1000;

export type SrsStateWire = 'New' | 'Learning' | 'Review' | 'Relearning';
export type MasteryLevelWire = 'new' | 'learning' | 'review' | 'mastered';

export type CardProgressWire = {
    cardUUID: string;
    // '' for rows migrated from before progress knew its set.
    studysetUUID: string;
    // ISO strings, as toISOString() writes them.
    lastStudied: string;
    nextReview: string;
    stability: number;
    difficulty: number;
    state: SrsStateWire;
    reps: number;
    lapses: number;
    scheduledDays: number;
    learningSteps: number;
    masteryLevel: MasteryLevelWire;
};

export type CardProgressResetWire = { studysetUUID: string; resetAt: string };

export type CardProgressPush = {
    rows: CardProgressWire[];
    resets: CardProgressResetWire[];
};

// 'reset': the row's review is at or before its set's reset on the server,
// so the server dropped it and the device deletes its copy.
export type CardProgressRejectReason = 'invalid' | 'too_many' | 'reset';

export type CardProgressPushResult = {
    // The server's row, where it beat the one sent.
    newer: CardProgressWire[];
    rejected: {
        kind: 'row' | 'reset';
        id: string;
        reason: CardProgressRejectReason;
    }[];
};

export type CardProgressChanges = {
    rows: (CardProgressWire & { seq: number })[];
    resets: (CardProgressResetWire & { seq: number })[];
    next: number;
    more: boolean;
    latest: number;
};

type Comparable = { lastStudied: string; reps: number };

const reviewedAt = (iso: string): number => {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : -Infinity;
};

// Latest review wins; on the same instant, the one with more reviews. A time
// that doesn't parse counts as oldest. > 0 when a is newer, 0 when tied.
export function compareProgress(a: Comparable, b: Comparable): number {
    const at = reviewedAt(a.lastStudied);
    const bt = reviewedAt(b.lastStudied);
    if (at !== bt) return at > bt ? 1 : -1;
    return Math.sign(a.reps - b.reps);
}
