// Crockford base32 without 0 and 1: no O/0, I/L/1 or U to misread.
export const JOIN_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const JOIN_CODE_LENGTH = 8;
export const CLASS_NAME_MAX = 100;

export type ClassRole = 'owner' | 'co_teacher' | 'student';

const JOIN_CODE_PATTERN = new RegExp(
    `^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`
);

// Accepts what people type or paste: any case, spaces and the display hyphen.
export const normalizeJoinCode = (input: string): string | null => {
    const code = input.toUpperCase().replace(/[\s-]/g, '');
    return JOIN_CODE_PATTERN.test(code) ? code : null;
};

export const formatJoinCode = (code: string): string =>
    `${code.slice(0, 4)}-${code.slice(4)}`;
