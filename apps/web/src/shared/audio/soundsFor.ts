import type { CardFileMetadata } from 'shared/types';

export type Sound = {
    /** The language to read the text or fallback in, if the set names one. */
    lang?: string;
} & (
    | {
          kind: 'clip';
          clip: CardFileMetadata;
          /** Read aloud if the clip can't be played. */
          fallback?: string;
      }
    | { kind: 'speech'; text: string }
);

// Such as "dormir (o-ue)": a hint, not part of the word.
export const withoutHints = (text: string) => {
    let rest = text;
    let before;
    do {
        before = rest;
        // The innermost ones first. Japanese and Chinese use the wide ones.
        rest = before.replace(/[(（][^()（）]*[)）]/g, ' ');
    } while (rest !== before);
    return rest.replace(/\s+/g, ' ').trim() || text;
};

/**
 * What one side of a card sounds like. Its own clips replace text-to-speech,
 * and only a side that may be read aloud falls back to it.
 */
export const soundsFor = ({
    clips,
    text,
    readAloud,
    lang,
}: {
    clips: CardFileMetadata[];
    text: string;
    readAloud: boolean;
    lang?: string;
}): Sound[] => {
    const trimmed = readAloud ? text.trim() : '';
    const speech = lang ? withoutHints(trimmed) : trimmed;
    const inLanguage = speech && lang ? { lang } : {};
    if (clips.length > 0) {
        return clips.map((clip, i) => ({
            kind: 'clip',
            clip,
            // Several broken clips must not read the text several times.
            ...(speech && i === 0 && { fallback: speech, ...inLanguage }),
        }));
    }
    return speech ? [{ kind: 'speech', text: speech, ...inLanguage }] : [];
};
