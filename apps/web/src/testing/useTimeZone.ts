import { afterAll, beforeAll } from 'vite-plus/test';

/**
 * Runs the enclosing describe block in the given time zone. Assigning TZ
 * re-reads the zone; deleting it does not, so restore by name.
 */
export const useTimeZone = (zone: string) => {
    const host = Intl.DateTimeFormat().resolvedOptions().timeZone;
    let previous: string | undefined;
    beforeAll(() => {
        previous = process.env.TZ;
        process.env.TZ = zone;
    });
    afterAll(() => {
        process.env.TZ = previous ?? host;
    });
};
