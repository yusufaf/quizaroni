export type CachedOptions = {
    /** How long a copy counts as fresh. */
    freshMs: number;
    /** How long to leave the source alone after a refresh failed. */
    retryMs: number;
    now?: () => number;
};

/**
 * One value from a slow or unreliable source. Once there is a copy, callers
 * always get it at once: an old one is replaced in the background, and stays
 * when that fails. Callers without a copy share one load.
 */
export class Cached<T> {
    private copy?: { value: T };
    private refreshAt = 0;
    private loading?: Promise<T>;
    private readonly now: () => number;

    constructor(
        private readonly load: () => Promise<T>,
        private readonly options: CachedOptions
    ) {
        this.now = options.now ?? Date.now;
    }

    get(): Promise<T> {
        if (!this.copy) return this.refresh();
        if (this.now() >= this.refreshAt) this.refresh().catch(() => {});
        return Promise.resolve(this.copy.value);
    }

    private refresh(): Promise<T> {
        this.loading ??= this.load()
            .then(
                (value) => {
                    this.copy = { value };
                    this.refreshAt = this.now() + this.options.freshMs;
                    return value;
                },
                (err: unknown) => {
                    this.refreshAt = this.now() + this.options.retryMs;
                    throw err;
                }
            )
            .finally(() => {
                this.loading = undefined;
            });
        return this.loading;
    }
}
