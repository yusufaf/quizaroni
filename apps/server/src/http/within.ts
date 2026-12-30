export const TIMED_OUT = Symbol('timed out');

/** The promise's result, or TIMED_OUT after `ms`. The promise itself goes on. */
export async function within<T>(
    promise: Promise<T>,
    ms: number
): Promise<T | typeof TIMED_OUT> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), ms);
    });
    try {
        return await Promise.race([promise, deadline]);
    } finally {
        clearTimeout(timer);
    }
}
