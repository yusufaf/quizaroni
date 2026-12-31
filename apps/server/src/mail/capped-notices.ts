import { FixedWindowLimiter } from '../http/rate-limit';
import type { Mailer } from './mailer';

const TOTAL_KEY = 'all';

export type NoticeLimit = { windowMs: number; max: number };

/** Emails the operator about events, and drops those past the limit. */
export function cappedNotices<T>(o: {
    mailer: Mailer;
    /** Names the notice in the log: "report notice". */
    label: string;
    limit: NoticeLimit;
    message: (event: T) => { to: string; subject: string; text: string };
}): (event: T) => void {
    const { windowMs, max } = o.limit;
    const limiter = new FixedWindowLimiter({ windowMs, max });
    let warned = false;

    return (event) => {
        if (!limiter.take(TOTAL_KEY).ok) {
            if (!warned) {
                const name = o.label[0]!.toUpperCase() + o.label.slice(1);
                console.warn(
                    `${name}s are capped at ${max} per ${Math.round(windowMs / 60_000)} minutes; dropping the rest until the window passes.`
                );
            }
            warned = true;
            return;
        }
        warned = false;
        o.mailer.notify({ ...o.message(event), label: o.label });
    };
}
