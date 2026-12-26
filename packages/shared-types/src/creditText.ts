// Control characters, and the marks that reorder text around them.
const UNSAFE_TEXT = /[\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu;

/** One line of credit text that is safe to show, or undefined when empty. */
export function creditText(value: unknown, max: number): string | undefined {
    if (typeof value !== 'string') return undefined;
    const clean = value.replace(UNSAFE_TEXT, ' ').trim();
    return Array.from(clean).slice(0, max).join('').trim() || undefined;
}
