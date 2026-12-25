export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

export type Outcome =
    | 'ok'
    | 'reconnect'
    | 'drive_full'
    | 'too_large'
    | 'failed';

/**
 * When to try again after a backup, or null to wait until the user reconnects.
 * `failures` counts the failed tries in a row, this one included.
 */
export function nextAttempt(
    outcome: Outcome,
    failures: number,
    now: Date
): Date | null {
    const after = (ms: number) => new Date(now.getTime() + ms);
    switch (outcome) {
        case 'ok':
            return after(WEEK_MS);
        case 'reconnect':
            return null;
        case 'drive_full':
        case 'too_large':
            return after(DAY_MS);
        case 'failed':
            return after(Math.min(HOUR_MS * 2 ** (failures - 1), DAY_MS));
    }
}
