import { z } from 'zod';
import type { Db } from '../db';
import { AVATAR_TYPES, SNIFF_BYTES, sniffContentType } from '../files/sniff';
import { isImageType, stripImageMetadata } from '../files/strip-metadata';
import { getSetting, putSetting, SETTING } from '../settings';

export const MAX_NAME_LENGTH = 60;
export const MAX_LOGO_BYTES = 128 * 1024;
// Room for a full-size logo as base64, a third larger, and the JSON around it.
export const BRANDING_BODY_LIMIT_BYTES = 256 * 1024;

/** The organization running this server. The logo is a data: URL. */
export type Branding = { name: string | null; logo: string | null };

export type LogoResult =
    | { ok: true; logo: string }
    | { ok: false; message: string };

export type SaveResult =
    | { ok: true; branding: Branding }
    | { ok: false; message: string };

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const NO_BRANDING: Branding = { name: null, logo: null };

const LOGO_URL = new RegExp(
    `^data:(?:${AVATAR_TYPES.join('|')});base64,[A-Za-z0-9+/]+={0,2}$`
);

const StoredSchema = z.object({
    name: z.string().min(1),
    logo: z.string().regex(LOGO_URL).nullable(),
});

// Strict and with a required name, so an empty or misspelled body can't clear
// what's there.
const SaveSchema = z.strictObject({
    name: z.string(),
    logo: z.string().nullable().optional(),
});

// Control and format characters: line breaks, zero-width characters and the
// ones that reorder text around them.
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}]/u;
// Except the two joiners inside a word, which Persian and Indic spellings and
// some emoji need.
const INNER_JOINERS =
    /(?<=[\p{L}\p{M}\p{S}])[\u200c\u200d](?=[\p{L}\p{M}\p{S}])/gu;

export function getBranding(db: Pick<Db, 'select'>): Branding {
    const raw = getSetting(db, SETTING.branding);
    if (raw === undefined) return NO_BRANDING;
    try {
        const parsed = StoredSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : NO_BRANDING;
    } catch {
        return NO_BRANDING;
    }
}

/** Checks an uploaded logo, sent as bare base64, and returns its data: URL. */
export function readLogo(base64: string): LogoResult {
    if (!BASE64.test(base64)) return { ok: false, message: 'Invalid image' };
    const bytes = Buffer.from(base64, 'base64');
    // The bytes decide the type, never the uploader: everyone's browser gets it.
    const type = sniffContentType(bytes.subarray(0, SNIFF_BYTES));
    if (
        !isImageType(type) ||
        !(AVATAR_TYPES as readonly string[]).includes(type)
    ) {
        return { ok: false, message: 'Only PNG, JPEG, and WebP are allowed' };
    }
    // Measured after cleaning, so hidden data doesn't count against the logo.
    const clean = stripImageMetadata(bytes, type);
    if (clean.length > MAX_LOGO_BYTES) {
        return { ok: false, message: 'The logo is larger than 128 KB' };
    }
    return {
        ok: true,
        logo: `data:${type};base64,${clean.toString('base64')}`,
    };
}

export function saveBranding(db: Db, body: unknown, now: Date): SaveResult {
    const parsed = SaveSchema.safeParse(body);
    if (!parsed.success) return { ok: false, message: 'Invalid branding' };

    const name = parsed.data.name.trim().replace(/ +/g, ' ');
    if (HIDDEN_CHARACTERS.test(name.replace(INNER_JOINERS, ''))) {
        return { ok: false, message: 'The name has unsupported characters' };
    }
    if (name.length > MAX_NAME_LENGTH) {
        return {
            ok: false,
            message: `The name is longer than ${MAX_NAME_LENGTH} characters`,
        };
    }

    let uploaded = parsed.data.logo;
    if (typeof uploaded === 'string') {
        const result = readLogo(uploaded);
        if (!result.ok) return result;
        uploaded = result.logo;
    }

    return db.transaction((tx): SaveResult => {
        const logo = uploaded === undefined ? getBranding(tx).logo : uploaded;
        if (name === '' && logo !== null) {
            return { ok: false, message: 'A logo needs a name' };
        }
        const branding: Branding = { name: name || null, logo };
        putSetting(tx, SETTING.branding, JSON.stringify(branding), now);
        return { ok: true, branding };
    });
}
