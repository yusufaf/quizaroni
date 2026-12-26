// What the server stores on a card (apps/server/src/files/sniff.ts). Browsers
// also report older names for some types, which it accepts too.
const TYPES = {
    image: [
        'image/png',
        'image/jpeg',
        'image/gif',
        'image/webp',
        'image/jpg',
        'image/pjpeg',
    ],
    audio: [
        'audio/mpeg',
        'audio/mp4',
        'audio/ogg',
        'audio/wav',
        'audio/mp3',
        'audio/x-m4a',
        'audio/m4a',
        'audio/x-m4b',
        'application/ogg',
        'audio/x-wav',
        'audio/wave',
        'audio/vnd.wave',
    ],
};
const EXTENSIONS = {
    image: /\.(png|jpe?g|gif|webp)$/i,
    audio: /\.(mp3|m4a|m4b|ogg|oga|opus|wav)$/i,
};
const MAX_FILE_BYTES = 25_000_000;

export type UploadKind = keyof typeof TYPES;

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';
// Extensions too: some systems know no type for .m4a or .ogg files.
export const AUDIO_ACCEPT =
    'audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav';

const kindOf = ({ type, name }: File): UploadKind | undefined =>
    (['image', 'audio'] as const).find((kind) =>
        // Browsers report no type for a file the system doesn't know.
        type ? TYPES[kind].includes(type) : EXTENSIONS[kind].test(name)
    );

/**
 * Splits picked or dropped files by kind, and says what is wrong with the
 * rest. A picker's `accept` is only a hint, and a drop ignores it.
 */
export function sortUploads(files: File[]) {
    const accepted: Record<UploadKind, File[]> = { image: [], audio: [] };
    const problems = new Set<'type' | 'empty' | 'tooLarge'>();
    for (const file of files) {
        const kind = kindOf(file);
        if (!kind) problems.add('type');
        else if (file.size === 0) problems.add('empty');
        else if (file.size > MAX_FILE_BYTES) problems.add('tooLarge');
        else accepted[kind].push(file);
    }
    return { accepted, problems };
}
