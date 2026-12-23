import type { ImageCredit } from '@quizaroni/shared-types';

/** Wikimedia Commons' `extmetadata`: many fields, each an HTML string. */
export type ExtMetadata = Record<string, { value?: unknown } | undefined>;

const ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
};

function decodeEntity(whole: string, name: string): string {
    if (!name.startsWith('#')) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name)
        ? Number.parseInt(name.slice(2), 16)
        : Number.parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
}

// Commons templates repeat some text in hidden elements.
const HIDDEN = /<([a-z]+)\b[^>]*\bdisplay:\s*none[^>]*>[\s\S]*?<\/\1\s*>/gi;

/** A field as plain text, or '' when it is missing. */
export function textOf(meta: ExtMetadata, field: string): string {
    const value = meta[field]?.value;
    if (typeof value !== 'string') return '';
    return value
        .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, '')
        .replace(HIDDEN, '')
        .replace(/<\/?(br|p|div|li|td|tr|table)\b[^>]*>/gi, ' ')
        .replace(/<[^>]*>/g, '')
        .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, decodeEntity)
        .replace(/\s+/g, ' ')
        .trim();
}

export type LicenseCredit = Pick<
    ImageCredit,
    'author' | 'license' | 'licenseUrl' | 'restrictions'
>;

const NO_CREDIT_NEEDED = new Set(['cc0', 'pd']);
// The suffix is a country. `nc` and `nd` look like one but forbid commercial
// use and changes.
const CREDIT_NEEDED = /^cc-by(-sa)?-\d\.\d(-(?!nc$|nd$)[a-z]{2})?$/;

/**
 * The credit an image needs, or undefined when it may not be used.
 *
 * - Allowed `License` codes, matched whole: `cc0`, `pd`, `cc-by-<version>` and
 *   `cc-by-sa-<version>`, the last two with an optional country, such as
 *   `cc-by-sa-2.0-fr`. Anything else is refused.
 * - `license` is the `LicenseShortName`.
 * - The author is `Attribution` (the wording the author asked for), or else
 *   `Artist`.
 * - `http://` licence links become `https://`.
 * - CC BY and CC BY-SA need both an author and a Creative Commons link. CC0 and public
 *   domain images need neither, but keep what they have.
 * - Keys with nothing to say are left out.
 */
export function toCredit(meta: ExtMetadata): LicenseCredit | undefined {
    const code = textOf(meta, 'License');
    const license = textOf(meta, 'LicenseShortName');
    const author = textOf(meta, 'Attribution') || textOf(meta, 'Artist');
    const licenseUrl = textOf(meta, 'LicenseUrl').replace(/^http:/, 'https:');
    const restrictions = textOf(meta, 'Restrictions');

    const allowed =
        NO_CREDIT_NEEDED.has(code) ||
        (CREDIT_NEEDED.test(code) &&
            author &&
            licenseUrl.startsWith('https://creativecommons.org/'));
    if (!allowed || !license) return undefined;
    return {
        ...(author && { author }),
        license,
        ...(licenseUrl && { licenseUrl }),
        ...(restrictions && { restrictions }),
    };
}
