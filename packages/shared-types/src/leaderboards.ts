// Class leaderboards, behind the instance's QZ_LEADERBOARDS flag. A student
// who joins a class's board sends one small row per study session and day.

export const LEADERBOARD_METRICS = [
    'days',
    'time',
    'sessions',
    'cards',
] as const;
export type LeaderboardMetric = (typeof LEADERBOARD_METRICS)[number];

export const LEADERBOARD_PERIODS = ['week', 'all'] as const;
export type LeaderboardPeriod = (typeof LEADERBOARD_PERIODS)[number];

// Named rows a board shows at most; small classes show fewer.
export const LEADERBOARD_TOP_MAX = 5;
// A day or a session with fewer cards than this scores nothing for it.
export const LEADERBOARD_MIN_CARDS = 5;

export const ACTIVITY_BATCH_MAX = 50;
// A pause longer than this between two answers counts as this much study.
export const ACTIVITY_GAP_CAP_MS = 2 * 60_000;

// One session's study on one of the device's local days. The numbers only
// grow, so a later row for the same session and day replaces an earlier one.
export type ActivityRow = {
    sessionId: string;
    userId: string;
    studysetUUID: string;
    // YYYY-MM-DD on the device.
    localDay: string;
    // The first and last answer that day.
    startedAt: string;
    endedAt: string;
    activeSeconds: number;
    // Distinct cards answered.
    cards: number;
    // The session was finished on this day.
    completed: boolean;
};

export type ActivityBatch = {
    rows: ActivityRow[];
    // The device's clock at upload, so the server can correct it.
    sentAt: string;
};

// One per row, in order. Every outcome is final: the device drops the row.
export type ActivityOutcome = 'stored' | 'ignored' | 'invalid';
export type ActivityBatchResult = { results: ActivityOutcome[] };

// The sets whose study counts on a board the caller joined.
export type ActivityScope = {
    sets: { studysetUUID: string; joinedAt: string }[];
    // Lets the device convert joinedAt to its own clock.
    now: string;
};

export type LeaderboardRow = {
    place: number;
    name: string;
    // Days, whole minutes, sessions or cards.
    value: number;
    isYou: boolean;
};

export type LeaderboardView = {
    enabled: boolean;
    joined: boolean;
    // Students with a score.
    participants: number;
    top: LeaderboardRow[];
    // A tied group too big to name.
    tied: { place: number; count: number; value: number } | null;
    you: { place: number; value: number; listed: boolean } | null;
};

// An idle open tab doesn't count as study time past this.
export const IDLE_GAP_CAP_MS = 5 * 60_000;

const DAY_MS = 24 * 60 * 60_000;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Whole days since 1970-01-01, or null for anything but a real date.
export const dayNumber = (day: string): number | null => {
    if (!DAY_PATTERN.test(day)) return null;
    const ms = Date.parse(`${day}T00:00:00Z`);
    if (Number.isNaN(ms)) return null;
    // Some engines roll 2026-02-30 over to March.
    return new Date(ms).toISOString().slice(0, 10) === day ? ms / DAY_MS : null;
};

export const addDays = (day: string, days: number): string =>
    new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
        .toISOString()
        .slice(0, 10);

// The Monday that starts the day's week.
export const mondayOf = (day: string): string => {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    return addDays(day, -((weekday + 6) % 7));
};

// Sum of the gaps between a session's events, each capped.
export const activeSeconds = (
    startedAt: Date,
    answeredAt: Date[],
    completedAt: Date | null,
    gapCapMs = IDLE_GAP_CAP_MS
): number => {
    const events = [startedAt, ...answeredAt];
    if (completedAt) events.push(completedAt);
    const times = events.map((d) => d.getTime()).sort((a, b) => a - b);
    let ms = 0;
    for (let i = 1; i < times.length; i++) {
        const gap = (times[i] ?? 0) - (times[i - 1] ?? 0);
        ms += Math.min(Math.max(gap, 0), gapCapMs);
    }
    return Math.round(ms / 1000);
};
