export type TakeResult =
    | { ok: true }
    | { ok: false; retryAfterSeconds: number };

type Window = { start: number; count: number };

// In memory and per process, like Better Auth's own limiter: a self-host
// instance is one process, and a restart only resets the counts.
export class FixedWindowLimiter {
    // Map order is window-start order (a renewed key is re-inserted), so the
    // oldest windows are always at the front.
    private readonly windows = new Map<string, Window>();
    private readonly windowMs: number;
    private readonly max: number;
    private readonly now: () => number;
    private readonly maxKeys: number;

    constructor(o: {
        windowMs: number;
        max: number;
        now?: () => number;
        maxKeys?: number;
    }) {
        this.windowMs = o.windowMs;
        this.max = o.max;
        this.now = o.now ?? Date.now;
        this.maxKeys = o.maxKeys ?? 10_000;
    }

    get size(): number {
        return this.windows.size;
    }

    // Like take, but never counts and never creates a window.
    peek(key: string): TakeResult {
        const now = this.now();
        const current = this.windows.get(key);
        if (current && this.isLive(current, now) && current.count >= this.max) {
            return this.blocked(current, now);
        }
        return { ok: true };
    }

    take(key: string): TakeResult {
        const now = this.now();
        const current = this.windows.get(key);
        if (current && this.isLive(current, now)) {
            if (current.count >= this.max) return this.blocked(current, now);
            current.count += 1;
            return { ok: true };
        }
        if (current) this.windows.delete(key);
        else if (this.windows.size >= this.maxKeys) this.evict(now);
        this.windows.set(key, { start: now, count: 1 });
        return { ok: true };
    }

    // Gives back a slot taken for work that then failed.
    release(key: string): void {
        const current = this.windows.get(key);
        if (current && this.isLive(current, this.now()) && current.count > 0) {
            current.count -= 1;
        }
    }

    private isLive(window: Window, now: number): boolean {
        return now - window.start < this.windowMs;
    }

    private blocked(window: Window, now: number): TakeResult {
        return {
            ok: false,
            retryAfterSeconds: Math.max(
                1,
                Math.ceil((window.start + this.windowMs - now) / 1000)
            ),
        };
    }

    // Expired windows sit at the front, so stop at the first live one. Still
    // full: drop the oldest live window rather than grow or refuse everyone.
    private evict(now: number): void {
        for (const [key, window] of this.windows) {
            if (this.isLive(window, now)) break;
            this.windows.delete(key);
        }
        if (this.windows.size >= this.maxKeys) {
            const oldest = this.windows.keys().next().value;
            if (oldest !== undefined) this.windows.delete(oldest);
        }
    }
}
