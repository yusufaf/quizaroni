import type { SetLanguages } from '@quizaroni/shared-types';
import { sameLanguage } from 'shared/audio/pickVoice';
import type { CardSide } from 'shared/types';

/** What to read when someone selects Listen. */
export type ListenText = { text: string; lang: string };

const languageOf = (
    languages: SetLanguages | undefined,
    side: CardSide
): string | undefined =>
    (side === 'term'
        ? languages?.termLanguage
        : languages?.definitionLanguage) || undefined;

/** For the element that shows one side of a card. */
export const cardTextProps = (
    languages: SetLanguages | undefined,
    side: CardSide
) => ({ lang: languageOf(languages, side), dir: 'auto' }) as const;

/**
 * Listen is for learning a language, so only sets whose sides are in two
 * different ones have it.
 */
export const listenTo = (
    languages: SetLanguages | undefined,
    side: CardSide,
    text: string
): ListenText | undefined => {
    const lang = languageOf(languages, side);
    const other = languageOf(
        languages,
        side === 'term' ? 'definition' : 'term'
    );
    return lang && other && !sameLanguage(lang, other) && text.trim()
        ? { text, lang }
        : undefined;
};
