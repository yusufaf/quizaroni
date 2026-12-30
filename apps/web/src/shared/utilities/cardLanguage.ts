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

/** A set for learning a language: its sides are in two different ones. */
export const hasTwoLanguages = (
    languages: SetLanguages | undefined
): boolean => {
    const term = languageOf(languages, 'term');
    const definition = languageOf(languages, 'definition');
    return !!term && !!definition && !sameLanguage(term, definition);
};

/** Listen is for learning a language, so only sets for that have it. */
export const listenTo = (
    languages: SetLanguages | undefined,
    side: CardSide,
    text: string
): ListenText | undefined => {
    const lang = languageOf(languages, side);
    return lang && hasTwoLanguages(languages) && text.trim()
        ? { text, lang }
        : undefined;
};
