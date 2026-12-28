import { CARD_FILE_TYPES } from '@quizaroni/shared-types';

export {
    CARD_FILE_TYPES,
    SNIFF_BYTES,
    type SniffedType,
    sniffContentType,
} from '@quizaroni/shared-types';

export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

// What browsers may report for an allowed file. Only used for an early
// reject at initiate; the bytes decide at complete.
export const DECLARED_CARD_TYPES: ReadonlySet<string> = new Set([
    ...CARD_FILE_TYPES,
    'image/jpg',
    'image/pjpeg',
    'audio/mp3',
    'audio/x-m4a',
    'audio/m4a',
    'audio/x-m4b',
    // Firefox, for .ogg files.
    'application/ogg',
    'audio/x-wav',
    'audio/wave',
    'audio/vnd.wave',
]);
