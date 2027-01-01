/** The calendar day here, as a number that grows by 86,400,000 a day. */
export const localMidnight = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

/** "today", "tomorrow" or "in 5 days", by the calendar here. */
export const relativeDay = (iso: string, now: Date, locale: string): string =>
    new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
        Math.max(
            0,
            (localMidnight(new Date(iso)) - localMidnight(now)) / 86_400_000
        ),
        'day'
    );
