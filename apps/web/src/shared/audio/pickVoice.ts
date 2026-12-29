type Voice = Pick<
    SpeechSynthesisVoice,
    'voiceURI' | 'lang' | 'default' | 'localService'
>;

// Android writes "es_ES".
const tagOf = (lang: string) => lang.replace(/_/g, '-').toLowerCase();
const baseOf = (tag: string) => tag.split('-')[0];

/** Whether a voice reads this language, in any of its regions. */
export const speaks = (voice: Pick<Voice, 'lang'>, lang: string): boolean =>
    baseOf(tagOf(voice.lang)) === baseOf(tagOf(lang));

/**
 * The voice to read a text with: the account's own voice if it speaks the
 * language, else the best one that does, else the account's own voice.
 */
export function pickVoice<T extends Voice>(
    voices: T[],
    { lang, preferredURI }: { lang?: string; preferredURI?: string }
): T | undefined {
    const preferred = preferredURI
        ? voices.find((voice) => voice.voiceURI === preferredURI)
        : undefined;
    if (!lang) return preferred;
    const speakers = voices.filter((voice) => speaks(voice, lang));
    if (preferred && speakers.includes(preferred)) return preferred;
    const exact = speakers.filter((voice) => tagOf(voice.lang) === tagOf(lang));
    const best = exact.length > 0 ? exact : speakers;
    return (
        best.find((voice) => voice.default) ??
        best.find((voice) => voice.localService) ??
        best[0] ??
        preferred
    );
}
