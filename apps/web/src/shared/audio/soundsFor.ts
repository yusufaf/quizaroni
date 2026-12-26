import type { CardFileMetadata } from 'shared/types';

export type Sound =
    // `fallback` is read aloud if the clip can't be played.
    | { kind: 'clip'; clip: CardFileMetadata; fallback?: string }
    | { kind: 'speech'; text: string };

/**
 * What one side of a card sounds like. Its own clips replace text-to-speech,
 * and only a side that may be read aloud falls back to it.
 */
export const soundsFor = ({
    clips,
    text,
    readAloud,
}: {
    clips: CardFileMetadata[];
    text: string;
    readAloud: boolean;
}): Sound[] => {
    const speech = readAloud ? text.trim() : '';
    if (clips.length > 0) {
        return clips.map((clip, i) => ({
            kind: 'clip',
            clip,
            // Several broken clips must not read the text several times.
            ...(speech && i === 0 && { fallback: speech }),
        }));
    }
    return speech ? [{ kind: 'speech', text: speech }] : [];
};
