/**
 * The secret in a set's share link, /view/<token>. Hex, so it has no hyphens
 * (a set's id does) and ends in nothing a chat app would cut off a link.
 */
const SHARE_TOKEN = /^[0-9a-f]{32}$/;

export function isShareToken(value: unknown): value is string {
    return typeof value === 'string' && SHARE_TOKEN.test(value);
}
