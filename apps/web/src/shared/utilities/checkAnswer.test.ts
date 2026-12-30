import { describe, expect, it } from 'vite-plus/test';

import type { CardSide } from 'shared/types';
import { accentedLetters } from './accentedLetters';
import {
    chooseMark,
    createMarker,
    findSlip,
    hintTextFor,
    likenessTo,
    type Evidence,
} from './checkAnswer';
import { judgeAnswer } from './judgeAnswer';

// Real entries. Spanish: Elementary Spanish I and II, University of Iowa,
// CC BY 4.0. French, German and Italian: Wikivoyage phrasebooks, CC BY-SA 4.0.
const SPANISH: [string, string][] = [
    ['la madre', 'mother'],
    ['el padre', 'father'],
    ['No comprendo', "I don't understand"],
    ['¿Cómo estás?', 'How are you?'],
    ['¿Qué tal?', 'How are you?'],
    ['aburrida', 'boring'],
    ['la cómoda', 'dresser'],
    ['cómoda', 'comfortable'],
    ['siete', '7'],
    ['veintiuno', '21'],
    ['Buenos días', 'Good morning'],
    ['la mesa', 'table'],
    ['el pollo', 'chicken'],
    ['la cafetería / el café', 'café'],
    ['tomar / sacar fotos', 'to take photos'],
    ['la bolsa', 'bag, purse'],
    ['favorito/a', 'favorite'],
    ['yo hablo', 'I speak'],
    ['dormir (o-ue)', 'to sleep'],
];
const FRENCH: [string, string][] = [
    ["l'eau", 'water'],
    ['noir/noire', 'black'],
    ['la sœur', 'sister'],
];
const GERMAN: [string, string][] = [
    ['der Tisch', 'table'],
    ['süß', 'sweet'],
    ['die Straße', 'street'],
];

const markerFor = (cards: [string, string][], termLanguage: string) => {
    const marker = createMarker(
        cards.map(([term, definition]) => ({
            cardUUID: term,
            term,
            definition,
        })),
        { termLanguage, definitionLanguage: 'en' }
    );
    return (typed: string, term: string, side: CardSide = 'term') =>
        marker(typed, term, side);
};
const spanish = markerFor(SPANISH, 'es-MX');
const french = markerFor(FRENCH, 'fr');
const german = markerFor(GERMAN, 'de');

const NOTHING: Evidence = {
    ownAnswer: 'none',
    samePrompt: 'none',
    isAnotherCard: false,
    isPart: false,
    isTypo: false,
};

describe('chooseMark', () => {
    it.each<[string, Partial<Evidence>, string]>([
        ['nothing matches', {}, 'wrong'],
        ['the exact answer', { ownAnswer: 'exact' }, 'correct'],
        ['accents or an article off', { ownAnswer: 'loose' }, 'note'],
        ['a typo', { isTypo: true }, 'typo'],
        ['part of the answer', { isPart: true }, 'part'],
        [
            'both part and typo, as the meaning may differ',
            { isPart: true, isTypo: true },
            'part',
        ],
        [
            'another card with the same prompt',
            { samePrompt: 'exact' },
            'correct',
        ],
        [
            'the same, with accents or an article off',
            { samePrompt: 'loose' },
            'note',
        ],
        [
            'another card with a different prompt, however alike',
            { isAnotherCard: true, isPart: true, isTypo: true },
            'wrong',
        ],
        [
            "its own answer, even if it's another card's too",
            { ownAnswer: 'exact', isAnotherCard: true },
            'correct',
        ],
        [
            "loosely its own answer, and exactly another card's",
            { ownAnswer: 'loose', isAnotherCard: true },
            'note',
        ],
        [
            'a shared prompt, and a card with a different one',
            { samePrompt: 'exact', isAnotherCard: true },
            'correct',
        ],
        [
            "loosely its own, and exactly a same-prompt card's",
            { ownAnswer: 'loose', samePrompt: 'exact' },
            'correct',
        ],
    ])('%s', (_, evidence, mark) => {
        expect(chooseMark({ ...NOTHING, ...evidence })).toBe(mark);
    });
});

describe('createMarker', () => {
    it.each([
        ['Spanish', SPANISH, spanish],
        ['French', FRENCH, french],
        ['German', GERMAN, german],
    ] as const)(
        "accepts every %s card's own answer, both ways",
        (_, cards, mark) => {
            for (const [term, definition] of cards) {
                expect([term, mark(term, term)]).toEqual([term, 'correct']);
                expect([
                    definition,
                    mark(definition, term, 'definition'),
                ]).toEqual([definition, 'correct']);
            }
        }
    );

    it.each([
        ['capitals and punctuation', 'cómo estás', '¿Cómo estás?', 'correct'],
        [
            'one of several answers',
            'el café',
            'la cafetería / el café',
            'correct',
        ],
        ['either ending', 'favorita', 'favorito/a', 'correct'],
        ['text in parentheses left out', 'dormir', 'dormir (o-ue)', 'correct'],
        ['a card with the same prompt', '¿Qué tal?', '¿Cómo estás?', 'correct'],
        ['accents missing', 'buenos dias', 'Buenos días', 'note'],
        ['the article missing', 'mesa', 'la mesa', 'note'],
        ['the wrong article', 'el mesa', 'la mesa', 'note'],
        ['the same prompt, accents missing', 'que tal', '¿Cómo estás?', 'note'],
        ['another ending', 'aburrido', 'aburrida', 'typo'],
        ['two letters swapped', 'el polol', 'el pollo', 'typo'],
        ['one word short', 'comprendo', 'No comprendo', 'part'],
        ["another card's answer", 'padre', 'la madre', 'wrong'],
        ['too little of the answer', 'yo', 'yo hablo', 'wrong'],
        ['nothing alike', 'gato', 'la mesa', 'wrong'],
        ['nothing typed', '  ', 'la mesa', 'wrong'],
        ['only punctuation', '?!', 'la mesa', 'wrong'],
    ])('Spanish: %s', (_, typed, term, mark) => {
        expect(spanish(typed, term)).toBe(mark);
    });

    it.each([
        ['a number for its word', 'seven', 'siete', 'correct'],
        ['a hyphen or not', 'twenty one', 'veintiuno', 'correct'],
        ['another number', '27', 'veintiuno', 'wrong'],
        ['one of two meanings', 'purse', 'la bolsa', 'part'],
        ['"to" missing', 'sleep', 'dormir (o-ue)', 'note'],
        ['a typo', 'chikcen', 'el pollo', 'typo'],
    ])('English: %s', (_, typed, term, mark) => {
        expect(spanish(typed, term, 'definition')).toBe(mark);
    });

    it('tells a word from the same word with an article', () => {
        expect(spanish('cómoda', 'cómoda')).toBe('correct');
        expect(spanish('cómoda', 'la cómoda')).toBe('note');
        expect(spanish('la cómoda', 'cómoda')).toBe('note');
    });

    it('knows the articles and spellings of French and German', () => {
        expect(french('eau', "l'eau")).toBe('note');
        expect(french('l’eau', "l'eau")).toBe('correct');
        expect(french('noire', 'noir/noire')).toBe('correct');
        expect(french('la soeur', 'la sœur')).toBe('correct');
        expect(german('Tisch', 'der Tisch')).toBe('note');
        expect(german('die Strasse', 'die Straße')).toBe('correct');
        expect(german('suess', 'süß')).toBe('note');
        expect(german('suss', 'süß')).toBe('note');
    });

    it.each([
        ['favorito/a', 'favorita', 'correct'],
        ['libro/s', 'libros', 'correct'],
        ['libro/s', 'librs', 'typo'],
        ['¿Cuánto/a/os/as?', 'cuántas', 'correct'],
        ['Estoy perdido/da.', 'Estoy perdido', 'correct'],
        ['Estoy perdido/da.', 'Estoy perdida', 'correct'],
        ['Voy a ser/ir allí', 'voy a ir allí', 'correct'],
        ['usted/tú', 'tú', 'correct'],
        ['ser/ir', 'ir', 'correct'],
        ['el/la estudiante', 'la estudiante', 'correct'],
        ['el/la estudiante', 'el', 'wrong'],
        ['nin\u0303o/a', 'niña', 'correct'],
        ['nin\u0303o/a', 'a', 'wrong'],
        ['Me llamo…', 'me llamo', 'correct'],
    ])('reads %s: %s is %s', (answer, typed, mark) => {
        expect(markerFor([[answer, 'x']], 'es')(typed, answer)).toBe(mark);
    });

    it.each([
        ['127', 'one hundred twenty-seven', 'correct'],
        ['127', 'one hundred twenty-one', 'wrong'],
        ['1/2', '1/2', 'correct'],
        ['1/2', '12', 'wrong'],
        ['11/12', '11/13', 'wrong'],
    ])('reads the number %s: %s is %s', (answer, typed, mark) => {
        const numbers = markerFor([['x', answer]], 'es');
        expect(numbers(typed, 'x', 'definition')).toBe(mark);
    });

    it("doesn't take cards without a text prompt for the same prompt", () => {
        const pictures = createMarker(
            [
                { cardUUID: 'dog', term: '', definition: 'dog' },
                { cardUUID: 'cat', term: '', definition: 'cat' },
            ],
            { termLanguage: 'es', definitionLanguage: 'en' }
        );
        expect(pictures('cat', 'dog', 'definition')).toBe('wrong');
        expect(pictures('dog', 'dog', 'definition')).toBe('correct');
    });

    it('keeps й and и apart, but not ё and е', () => {
        const russian = markerFor(
            [
                ['мой', 'my'],
                ['ещё', 'more'],
            ],
            'ru'
        );
        expect(russian('мои', 'мой')).toBe('wrong');
        expect(russian('еще', 'ещё')).toBe('note');
    });

    it('reads full-width parentheses as optional text', () => {
        const card = '勉強（べんきょう）';
        expect(markerFor([[card, 'study']], 'ja')('勉強', card)).toBe(
            'correct'
        );
    });

    it('treats a Japanese voicing mark as another letter', () => {
        const japanese = markerFor([['かき', 'persimmon']], 'ja');
        expect(japanese('かき', 'かき')).toBe('correct');
        expect(japanese('かぎ', 'かき')).toBe('wrong');
    });

    it('accepts an answer that is only symbols', () => {
        const symbols = markerFor([['?', 'question mark']], 'es');
        expect(symbols('?', '?')).toBe('correct');
        expect(symbols('!', '?')).toBe('wrong');
    });

    it('marks a card that has left the set as wrong', () => {
        expect(spanish('la mesa', 'gone')).toBe('wrong');
    });
});

describe('findSlip', () => {
    it.each([
        ['buenos dias', 'Buenos días', 'es', 'accents'],
        ['suess', 'süß', 'de', 'accents'],
        ['mesa', 'la mesa', 'es', 'missing'],
        ['eau', "l'eau", 'fr', 'missing'],
        ['sleep', 'to sleep', 'en', 'missing'],
        ['el mesa', 'la mesa', 'es-MX', 'article'],
        ['the dog', 'a dog', 'en', 'other'],
        ['the dog', 'dog', 'en', 'other'],
        ['el café', 'la cafetería / el café', 'es', 'other'],
        ['dormir', 'dormir (o-ue)', 'es', 'other'],
        ['¿Qué tal?', '¿Cómo estás?', 'es', 'other'],
        ['buenos días', '¡Buenos días!', 'es', undefined],
    ])('%s for %s (%s) is %s', (typed, card, lang, slip) => {
        expect(findSlip(typed, card, lang)).toBe(slip);
    });
});

describe('hintTextFor', () => {
    it.each([
        ['¿Qué tal?', 'es', 'Qué tal'],
        ['la cafetería / el café', 'es', 'cafetería'],
        ["l'eau", 'fr', 'eau'],
        ['el/la estudiante', 'es', 'estudiante'],
        ['noir/noire', 'fr', 'noir'],
        ['dormir (o-ue)', 'es', 'dormir'],
        ['to sleep', 'en', 'sleep'],
        ['la', 'es', 'la'],
        ['(?)', 'es', '(?)'],
    ])('%s (%s) hints at %s', (card, lang, hint) => {
        expect(hintTextFor(card, lang)).toBe(hint);
    });
});

it('offers the accented letters a set uses, and no other script', () => {
    expect(
        accentedLetters(['Él', 'mañana', '¿Qué?', '1º', 'がй한'], 'es')
    ).toEqual(['é', 'ñ']);
});

describe('judgeAnswer', () => {
    it.each([
        // mark, then easy, medium, hard
        ['correct', 'correct', 'correct', 'correct'],
        ['note', 'note', 'note', 'wrong'],
        ['typo', 'note', 'close', 'wrong'],
        ['part', 'close', 'close', 'wrong'],
        ['wrong', 'wrong', 'wrong', 'wrong'],
    ] as const)('%s is %s, %s or %s', (mark, ...verdicts) => {
        const levels = ['easy', 'medium', 'hard'] as const;
        expect(
            levels.map((difficulty) => judgeAnswer(mark, difficulty))
        ).toEqual(verdicts);
    });

    it.each([
        // typed, card, on Easy, on Medium
        ['el polo', 'el pollo', 'note', 'note'],
        ['to slep', 'to sleep', 'note', 'note'],
        ['la cafetría', 'la cafetería / el café', 'note', 'note'],
        [
            'no comprendo la pregunta',
            'Yo no comprendo la pregunta',
            'note',
            'note',
        ],
        ['polo', 'el pollo', 'wrong', 'wrong'],
        ['comprendo', 'No comprendo', 'note', 'wrong'],
        ['bag', 'bag, purse', 'wrong', 'wrong'],
    ])(
        'in an assignment, marks "%s" for "%s" as always',
        (typed, card, ...verdicts) => {
            const mark = createMarker(
                [{ cardUUID: 'a', term: card, definition: '-' }],
                { termLanguage: card.startsWith('to') ? 'en' : 'es' }
            )(typed, 'a', 'term');
            expect(['typo', 'part']).toContain(mark);
            expect(
                (['easy', 'medium'] as const).map((difficulty) =>
                    judgeAnswer(mark, difficulty, likenessTo(typed, card, 'es'))
                )
            ).toEqual(verdicts);
        }
    );

    it('takes the exact answer of a card with the same prompt as right', () => {
        const mark = markerFor(
            [
                ['el estudiante', 'student'],
                ['la estudiante', 'student'],
            ],
            'es'
        );
        expect(mark('la estudiante', 'el estudiante')).toBe('correct');
    });
});
