/** Who made a freely licensed image, and under which terms it may be shown. */
export type ImageCredit = {
    /** Where the image came from, e.g. 'wikimedia'. */
    provider: string;
    title: string;
    /** Missing only where the licence doesn't ask for one (public domain). */
    author?: string;
    /** Short licence name as people know it, e.g. 'CC BY-SA 4.0'. */
    license: string;
    licenseUrl?: string;
    sourceUrl: string;
    /** Limits other than copyright, e.g. 'trademarked'. */
    restrictions?: string;
};

// Credits become links on public pages, and any client can send one. The whole
// host is spelled out, so no other site or scheme can match.
const SOURCE_URL = /^https:\/\/commons\.wikimedia\.org\/[^\s"'<>\\]+$/;
const LICENSE_URL = /^https:\/\/creativecommons\.org\/[^\s"'<>\\]+$/;
const URL_MAX = 2000;

// Control characters, and the marks that reorder text around them.
const UNSAFE_TEXT = /[\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu;

function text(value: unknown, max: number): string | undefined {
    if (typeof value !== 'string') return undefined;
    const clean = value.replace(UNSAFE_TEXT, ' ').trim();
    return Array.from(clean).slice(0, max).join('').trim() || undefined;
}

const url = (value: unknown, pattern: RegExp): string | undefined =>
    typeof value === 'string' && value.length <= URL_MAX && pattern.test(value)
        ? value
        : undefined;

/**
 * The credit in `value`, rebuilt field by field, or undefined when it isn't
 * one. The server and the web app both read credits through this.
 */
export function readImageCredit(value: unknown): ImageCredit | undefined {
    if (typeof value !== 'object' || value === null) return undefined;
    const raw = value as Record<string, unknown>;
    const provider = text(raw.provider, 40);
    const title = text(raw.title, 300);
    const license = text(raw.license, 60);
    const sourceUrl = url(raw.sourceUrl, SOURCE_URL);
    if (!provider || !title || !license || !sourceUrl) return undefined;
    const author = text(raw.author, 300);
    const licenseUrl = url(raw.licenseUrl, LICENSE_URL);
    const restrictions = text(raw.restrictions, 200);
    return {
        provider,
        title,
        ...(author && { author }),
        license,
        ...(licenseUrl && { licenseUrl }),
        sourceUrl,
        ...(restrictions && { restrictions }),
    };
}
