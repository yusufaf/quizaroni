type Voice = Pick<
    SpeechSynthesisVoice,
    'voiceURI' | 'lang' | 'default' | 'localService'
>;

// Android writes "es_ES".
const tagOf = (lang: string) => lang.replace(/_/g, '-').toLowerCase();

// Codes that voices use for a language the app names otherwise. Android still
// has the old codes for Hebrew, Indonesian and Yiddish.
const SAME_LANGUAGE: Record<string, string> = {
    cmn: 'zh',
    in: 'id',
    iw: 'he',
    ji: 'yi',
    nb: 'no',
    nn: 'no',
    tl: 'fil',
};

const languageOf = (lang: string): string => {
    const tag = tagOf(lang);
    // Cantonese, which shares its code with Mandarin but isn't understood as it.
    if (/^(yue|zh-(yue|(hant-)?(hk|mo)))\b/.test(tag)) return 'yue';
    const base = tag.split('-')[0]!;
    return SAME_LANGUAGE[base] ?? base;
};

/** Whether two tags name one language, in any of its regions. */
export const sameLanguage = (a: string, b: string): boolean =>
    languageOf(a) === languageOf(b);

/** Whether a voice reads this language, in any of its regions. */
export const speaks = (voice: Pick<Voice, 'lang'>, lang: string): boolean =>
    sameLanguage(voice.lang, lang);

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
