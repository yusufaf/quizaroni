import type { SetLanguages } from '@quizaroni/shared-types';
import type { Card, CardSide } from 'shared/types';
import { stringSimilarity } from './stringSimilarity';

/**
 * How a typed answer compares with a card:
 * - `correct`: the answer, or one of several the card lists
 * - `note`: right, but accents, an article or "to" are off
 * - `typo`, `part`: close, so the student or the difficulty decides
 * - `wrong`: anything else
 */
export type Mark = 'correct' | 'note' | 'typo' | 'part' | 'wrong';

/** `loose` matches ignore accents, articles and "to". */
export type Match = 'exact' | 'loose' | 'none';

export type Evidence = {
    /** Against this card's own answer. */
    ownAnswer: Match;
    /** Against the answers of other cards with the same prompt. */
    samePrompt: Match;
    /** It's the answer to a card with a different prompt. */
    isAnotherCard: boolean;
    /** Every word is in the answer, and there are enough of them. */
    isPart: boolean;
    /** At least 75% alike. */
    isTypo: boolean;
};

const ARTICLES: Record<string, string> = {
    en: 'the a an to',
    es: 'el la los las un una unos unas',
    fr: 'le la les l un une des du',
    de: 'der die das den dem ein eine einen',
    it: 'il lo la l i gli le un uno una',
    pt: 'o a os as um uma uns umas',
};

const ONES =
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
        ' '
    );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

// Short endings written after a slash, as in "casado/a" and "Lehrer/in".
const ENDINGS = new Set('a o e s n r as os es en er in'.split(' '));

const TYPO_SIMILARITY = 0.75;
const MIN_PART_LETTERS = 3;

const languageCode = (tag: string) => (tag.split('-')[0] ?? '').toLowerCase();

const isArticle = (word: string, lang: string): boolean =>
    !!ARTICLES[lang]?.split(' ').includes(word.toLowerCase());

const dropArticle = (words: string, lang: string): string => {
    const [first = '', ...rest] = words.split(' ');
    return rest.length > 0 && isArticle(first, lang) ? rest.join(' ') : words;
};

const simplify = (text: string, apostrophe: '' | ' '): string =>
    text
        .normalize('NFC')
        .toLowerCase()
        .replace(/ß/g, 'ss')
        .replace(/œ/g, 'oe')
        .replace(/æ/g, 'ae')
        .replace(/['’‘`´]/g, apostrophe)
        .replace(/-/g, '')
        // Not a separator in 1/2, which isn't 12.
        .replace(/(\d)\/(?=\d)/g, '$1⁄')
        .replace(/[¿?¡!.,;:"“”„«»()/…、。！？・，；：（）]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const joined = (text: string) => simplify(text, '').replace(/ /g, '');

// Only Latin, Greek and Cyrillic accents: the marks in Japanese or Arabic
// make a different letter, and so does the one in the Russian й.
const withoutAccents = (text: string) =>
    text
        .normalize('NFD')
        .replace(/(и\u0306)|[\u0300-\u036f]/g, '$1')
        .normalize('NFC');

const looseWords = (text: string, lang: string): string =>
    dropArticle(withoutAccents(simplify(text, ' ')), lang);

/** Without accents, articles and spaces. "süß" gives both "suss" and "suess". */
const looseForms = (text: string, lang: string): [string, string] => {
    const words = simplify(text, ' ');
    const spelledOut = words
        .replace(/ä/g, 'ae')
        .replace(/ö/g, 'oe')
        .replace(/ü/g, 'ue');
    const form = (value: string) =>
        dropArticle(withoutAccents(value), lang).replace(/ /g, '');
    return [form(words), form(spelledOut)];
};

const numberInEnglish = (text: string): string | undefined => {
    if (!/^\s*\d{1,3}\s*$/.test(text)) return undefined;
    const say = (n: number): string => {
        if (n < 20) return ONES[n] ?? '';
        const rest = (size: number) => (n % size ? ` ${say(n % size)}` : '');
        return n < 100
            ? `${TENS[Math.floor(n / 10) - 2]}${rest(10)}`
            : `${ONES[Math.floor(n / 100)]} hundred${rest(100)}`;
    };
    return say(Number(text));
};

const isDigits = (text: string) => /^[\d⁄]+$/.test(text);

const withoutParentheses = (text: string) =>
    text.replace(/\([^)]*\)|（[^）]*）/g, ' ');

/** What "/a" makes of the word before it, or the word it is by itself. */
const withEnding = (word: string, ending: string): string => {
    // "perdido/da" repeats the consonant.
    if (ending.length === 2 && word.at(-2) === ending[0]) {
        return word.slice(0, -2) + ending;
    }
    // "usted/tú" is two words.
    if (!ENDINGS.has(ending)) return ending;
    // "casado/a" swaps the last vowel, and "libro/s" adds to the word.
    return /^[aeio]/.test(ending)
        ? word.replace(/[aeo]$/, '') + ending
        : word + ending;
};

/**
 * "favorito/a" is favorito or favorita, "noir/noire" is either word, and
 * "el/la estudiante" takes either article.
 */
const splitSlashes = (text: string, lang: string): string[] => {
    const articles = /^\s*(\p{L}+)\/(\p{L}+)(\s.+)$/u.exec(text);
    if (articles) {
        const [, first = '', second = '', rest = ''] = articles;
        if (isArticle(first, lang) && isArticle(second, lang)) {
            return [first + rest, second + rest];
        }
    }
    if (/^\s*\p{L}+(\/\p{L}+)+\s*$/u.test(text)) {
        const [first = '', ...others] = text.trim().split('/');
        if (first.length <= 2 || others.some((word) => word.length > 2)) {
            return [text, first, ...others];
        }
    }
    const match = /(\p{L}{3,})((?:\/\p{L}{1,2})+)(?!\p{L})/u.exec(text);
    const word = match?.[1];
    const endings = match?.[2]?.slice(1).split('/');
    if (!match || !word || !endings) return [text];
    return [word, ...endings.map((ending) => withEnding(word, ending))].map(
        (form) =>
            text.slice(0, match.index) +
            form +
            text.slice(match.index + match[0].length)
    );
};

type Answer = {
    exact: Set<string>;
    loose: Set<string>;
    /** Each listed answer once, for measuring typos. */
    listed: string[];
    longest: number;
    isNumber: boolean;
    words: Set<string>;
    /** The answers between separators, for spotting one of several. */
    pieces: Set<string>;
};

const SEPARATORS = / \/ | \/|\/ |[;；]/;

/** Every way to write the card's answer that counts as the answer. */
const listVariants = (text: string, plain: string, lang: string) => {
    const variants = new Set([text]);
    for (const version of [plain, text.replace(/[()（）]/g, ' ')]) {
        for (const form of splitSlashes(version, lang)) {
            for (const option of [form, ...form.split(SEPARATORS)]) {
                if (joined(option)) variants.add(option);
            }
        }
    }
    return variants;
};

const readAnswer = (cardText: string, lang: string): Answer => {
    const text = cardText.normalize('NFC');
    const plain = withoutParentheses(text);
    const variants = listVariants(text, plain, lang);
    const isNumber = [...variants].every((option) => isDigits(joined(option)));
    if (lang === 'en') {
        for (const option of variants) {
            const words = numberInEnglish(option);
            if (words) variants.add(words);
        }
    }
    const options = [...variants];
    const listed = [
        ...new Set(options.map((option) => looseForms(option, lang)[0])),
    ];
    return {
        exact: new Set(options.map(joined)),
        loose: new Set(options.flatMap((option) => looseForms(option, lang))),
        listed,
        longest: Math.max(...listed.map((option) => option.length)),
        isNumber,
        words: new Set(
            splitSlashes(plain, lang).flatMap((form) =>
                looseWords(form, lang).split(' ')
            )
        ),
        pieces: new Set(
            plain
                .split(/[/;,?；，、？]| or | o /)
                .filter((piece) => joined(piece))
                .map((piece) => looseForms(piece, lang)[0])
        ),
    };
};

/** Edit distance where swapping two neighbouring letters counts once. */
const countSlips = (a: string, b: string): number => {
    let beforePrevious: number[] = [];
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        for (let j = 1; j <= b.length; j++) {
            let cost = Math.min(
                (previous[j] ?? 0) + 1,
                (current[j - 1] ?? 0) + 1,
                (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
            if (
                i > 1 &&
                j > 1 &&
                a[i - 1] === b[j - 2] &&
                a[i - 2] === b[j - 1]
            ) {
                cost = Math.min(cost, (beforePrevious[j - 2] ?? 0) + 1);
            }
            current.push(cost);
        }
        beforePrevious = previous;
        previous = current;
    }
    return previous[b.length] ?? 0;
};

const isLikelyTypo = (typed: string, answer: string): boolean => {
    const longer = Math.max(typed.length, answer.length);
    const allowed = longer * (1 - TYPO_SIMILARITY);
    return (
        longer > 0 &&
        Math.abs(typed.length - answer.length) <= allowed &&
        countSlips(typed, answer) <= allowed
    );
};

type Side = {
    lang: string;
    answers: Answer[];
    /** The card's text on this side, for finding cards with the same prompt. */
    prompts: string[];
    exact: Map<string, number[]>;
    loose: Map<string, number[]>;
};

const addTo = (index: Map<string, number[]>, key: string, card: number) => {
    const cards = index.get(key);
    if (cards) cards.push(card);
    else index.set(key, [card]);
};

const readSide = (texts: string[], lang: string): Side => {
    const answers = texts.map((text) => readAnswer(text, lang));
    const exact = new Map<string, number[]>();
    const loose = new Map<string, number[]>();
    answers.forEach((answer, card) => {
        answer.exact.forEach((form) => addTo(exact, form, card));
        answer.loose.forEach((form) => addTo(loose, form, card));
    });
    return {
        lang,
        answers,
        prompts: texts.map((text) => simplify(text, '')),
        exact,
        loose,
    };
};

const collectEvidence = (
    typed: string,
    card: number,
    answerSide: Side,
    promptSide: Side
): Evidence | undefined => {
    const answer = answerSide.answers[card];
    const { lang } = answerSide;
    const spelled = lang === 'en' ? numberInEnglish(typed) : undefined;
    const versions = spelled ? [typed, spelled] : [typed];
    const exact = versions.map(joined);
    const loose = versions.flatMap((version) => looseForms(version, lang));
    const [first = ''] = exact;
    const [firstLoose = ''] = loose;
    if (!answer || !first) return undefined;

    const cardsWith = (index: Map<string, number[]>, forms: string[]) =>
        forms
            .flatMap((form) => index.get(form) ?? [])
            .filter((other) => other !== card);
    const hasSamePrompt = (other: number) =>
        // A card that shows only a picture or sound has no prompt to share.
        !!promptSide.prompts[card] &&
        promptSide.prompts[other] === promptSide.prompts[card];
    const exactCards = cardsWith(answerSide.exact, exact);
    const looseCards = cardsWith(answerSide.loose, loose);

    const matches = (isExact: boolean, isLoose: boolean): Match =>
        isExact ? 'exact' : isLoose ? 'loose' : 'none';
    const isNumber = isDigits(first) || answer.isNumber;
    const words = looseWords(typed, lang).split(' ').filter(Boolean);

    return {
        ownAnswer: matches(
            exact.some((form) => answer.exact.has(form)),
            loose.some((form) => answer.loose.has(form))
        ),
        samePrompt: matches(
            exactCards.some(hasSamePrompt),
            looseCards.some(hasSamePrompt)
        ),
        isAnotherCard: [...exactCards, ...looseCards].some(
            (other) => !hasSamePrompt(other)
        ),
        isPart:
            !isNumber &&
            words.length > 0 &&
            words.every((word) => answer.words.has(word)) &&
            ((firstLoose.length >= MIN_PART_LETTERS &&
                answer.pieces.has(firstLoose)) ||
                firstLoose.length * 2 >= answer.longest),
        isTypo:
            !isNumber &&
            answer.listed.some((option) => isLikelyTypo(firstLoose, option)),
    };
};

/**
 * Turns the evidence into a mark. More than one thing can be true at once, so
 * the order of the checks is what matters:
 * - "padre" is one letter from "madre", but it's another card's answer.
 * - "comprendo" is close to "No comprendo", and means the opposite.
 * - "¿Qué tal?" is another card's answer, but both cards ask "How are you?".
 */
export const chooseMark = ({
    ownAnswer,
    samePrompt,
    isAnotherCard,
    isPart,
    isTypo,
}: Evidence): Mark => {
    const matches = [ownAnswer, samePrompt];
    if (matches.includes('exact')) return 'correct';
    if (matches.includes('loose')) return 'note';
    if (isAnotherCard) return 'wrong';
    if (isPart) return 'part';
    return isTypo ? 'typo' : 'wrong';
};

type MarkableCard = Pick<Card, 'cardUUID' | CardSide>;

/** Marks answers typed for the cards of a set in two languages. */
export const createMarker = (
    cards: MarkableCard[],
    {
        termLanguage = '',
        definitionLanguage = '',
    }: Pick<SetLanguages, 'termLanguage' | 'definitionLanguage'>
) => {
    const sides: Record<CardSide, Side> = {
        term: readSide(
            cards.map((card) => card.term),
            languageCode(termLanguage)
        ),
        definition: readSide(
            cards.map((card) => card.definition),
            languageCode(definitionLanguage)
        ),
    };
    const position = new Map(cards.map((card, i) => [card.cardUUID, i]));

    return (typed: string, cardUUID: string, side: CardSide): Mark => {
        const card = position.get(cardUUID);
        if (card === undefined) return 'wrong';
        // An answer that is only symbols has nothing left to compare.
        const answer = cards[card]?.[side].trim();
        if (typed.trim() && typed.trim() === answer) return 'correct';
        const evidence = collectEvidence(
            typed,
            card,
            sides[side],
            sides[side === 'term' ? 'definition' : 'term']
        );
        return evidence ? chooseMark(evidence) : 'wrong';
    };
};

/**
 * How alike a typed answer and the closest one on the card are, articles and
 * accents included, from 0 to 1.
 */
export const likenessTo = (
    typed: string,
    cardText: string,
    language = ''
): number => {
    const plain = (text: string) => text.toLowerCase().trim();
    const text = cardText.normalize('NFC');
    const variants = listVariants(
        text,
        withoutParentheses(text),
        languageCode(language)
    );
    return Math.max(
        ...[...variants].map((variant) =>
            stringSimilarity(plain(typed.normalize('NFC')), plain(variant))
        )
    );
};

/** What an accepted answer had different from the card's. */
export type Slip = 'accents' | 'missing' | 'article' | 'other';

/** Undefined when the answer was typed in full. */
export const findSlip = (
    typed: string,
    cardText: string,
    language = ''
): Slip | undefined => {
    if (joined(typed) === joined(cardText)) return undefined;
    const lang = languageCode(language);
    const articleOf = (text: string) => {
        const [first = '', ...rest] = withoutAccents(simplify(text, ' ')).split(
            ' '
        );
        return rest.length > 0 && isArticle(first, lang) ? first : '';
    };
    const typedForms = looseForms(typed, lang);
    const typedArticle = articleOf(typed);
    const text = cardText.normalize('NFC');
    const slips = new Set<Slip>();
    for (const variant of listVariants(text, withoutParentheses(text), lang)) {
        // One of several answers, typed in full.
        if (joined(variant) === joined(typed)) return 'other';
        const forms = looseForms(variant, lang);
        if (!forms.some((form) => typedForms.includes(form))) continue;
        const article = articleOf(variant);
        if (article === typedArticle) slips.add('accents');
        else if (!typedArticle) slips.add('missing');
        // "the dog" for "a dog" is nothing to correct in English.
        else if (article && lang !== 'en') slips.add('article');
    }
    const order = ['accents', 'missing', 'article'] as const;
    return order.find((slip) => slips.has(slip)) ?? 'other';
};

/** The part of an answer worth a hint: "gato" for "¡El gato! (animal)". */
export const hintTextFor = (cardText: string, language = ''): string => {
    const lang = languageCode(language);
    const [first = ''] = withoutParentheses(cardText.normalize('NFC')).split(
        SEPARATORS
    );
    const [form = ''] = splitSlashes(first, lang);
    const words = form
        .replace(/^(\p{L}+)(?:\/\p{L}+)+$/u, '$1')
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
    const [, article = '', rest = ''] =
        /^(\p{L}+)(?:['’]|\s+)(.+)$/su.exec(words) ?? [];
    return (isArticle(article, lang) ? rest : words) || cardText;
};
