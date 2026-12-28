import { describe, expect, it } from 'vite-plus/test';

import { Card } from 'shared/types';
import { cardMedia } from '../../testing/ankiPackage';
import { generateEmptyCard } from './createUtils';
import {
    MAX_BUCKET_SIZE,
    findEditorDuplicates,
    findImportDuplicates,
    isInflectionPair,
    looseKey,
    matchableCards,
    strictKey,
} from './duplicateCards';

const card = (term: string, definition: string, extra: Partial<Card> = {}) => ({
    ...generateEmptyCard(),
    term,
    definition,
    ...extra,
});

const withImage = (term: string, definition: string) =>
    card(term, definition, {
        files: [{ association: 'term' } as unknown as Card['files'][number]],
    });

const kindsAgainst = (existing: Card[], candidates: Card[]) =>
    findImportDuplicates(candidates, existing).map((m) => m && m.kind);

describe('strictKey', () => {
    it('keeps everything today’s import kept apart', () => {
        const distinct: [string, string][] = [
            ['año', 'ano'],
            ['él', 'el'],
            ['C', 'C++'],
            ['C++', 'C#'],
            ['Na', 'Na+'],
            ['-5', '5'],
            ["f'(x)", 'f(x)'],
            ['x²', 'x2'],
            ['10²', '102'],
            ['CO₂', 'CO2'],
            ['a  b', 'a b'],
            ['ＡＢＣ', 'abc'],
        ];
        for (const [a, b] of distinct) {
            expect(strictKey(a), `${a} vs ${b}`).not.toBe(strictKey(b));
        }
    });

    it('matches case, surrounding space and canonically equal text', () => {
        expect(strictKey('  Photosynthesis ')).toBe(
            strictKey('photosynthesis')
        );
        expect(strictKey('café')).toBe(strictKey('café'));
    });
});

describe('looseKey', () => {
    it('folds accents, width, ß and punctuation', () => {
        expect(looseKey('Café')).toBe(looseKey('cafe'));
        expect(looseKey('ＡＢＣ')).toBe('abc');
        expect(looseKey('STRASSE')).toBe(looseKey('straße'));
        expect(looseKey('Hello, world!')).toBe('hello world');
        expect(looseKey('Ελλάδα')).toBe(looseKey('Ελλαδα'));
    });

    it('keeps combining marks that change a kana letter', () => {
        expect(looseKey('が')).not.toBe(looseKey('か'));
    });

    it('keeps symbols that carry meaning', () => {
        expect(looseKey('C++')).not.toBe(looseKey('C'));
        expect(looseKey('x+1')).not.toBe(looseKey('x-1'));
        expect(looseKey('C#')).not.toBe(looseKey('C'));
        expect(looseKey('-5')).not.toBe(looseKey('5'));
        expect(looseKey("f'(x)")).not.toBe(looseKey('f(x)'));
        expect(looseKey('50%')).not.toBe(looseKey('50'));
    });

    it('treats a hyphen between letters as a space', () => {
        expect(looseKey('self-esteem')).toBe(looseKey('self esteem'));
    });
});

describe('isInflectionPair', () => {
    it.each([
        ['niño', 'niña'],
        ['gato', 'gatos'],
        ['este', 'esta'],
        ['lehrer', 'lehrerin'],
        ['cat', 'cats'],
        ['profesor', 'profesora'],
        ['bueno', 'buena'],
    ])('treats %s / %s as an inflection', (a, b) => {
        expect(isInflectionPair(a, b)).toBe(true);
    });

    it.each([
        ['photosynthesis', 'photosynthsis'],
        ['mitochondria', 'mitochondira'],
        ['abraham lincoln', 'abraham lincon'],
        ['colour', 'color'],
        ['mitochondria', 'mitochondrai'],
        ['cafe', 'cafe'],
    ])('treats %s / %s as a typo', (a, b) => {
        expect(isInflectionPair(a, b)).toBe(false);
    });
});

describe('findImportDuplicates', () => {
    it('keeps today’s behaviour: same term as an existing card is unticked', () => {
        const [match] = findImportDuplicates(
            [card('Bank', 'money place')],
            [card('bank', 'river side')]
        );
        expect(match).toEqual({
            kind: 'sameTerm',
            source: 'existing',
            matchIndex: 0,
            autoDeselect: true,
        });
    });

    it('still unticks a same-term row when the existing card has an image', () => {
        const [match] = findImportDuplicates(
            [card('Femur', 'thigh bone')],
            [withImage('femur', 'thigh bone')]
        );
        expect(match?.autoDeselect).toBe(true);
    });

    it('unticks the later copy of an exact duplicate within the batch', () => {
        const matches = findImportDuplicates(
            [
                card('Osmosis', 'water through a membrane'),
                card('osmosis ', 'Water through a membrane'),
            ],
            []
        );
        expect(matches[0]).toBeNull();
        expect(matches[1]).toEqual({
            kind: 'exact',
            source: 'batch',
            matchIndex: 0,
            autoDeselect: true,
        });
    });

    it('only chips a homonym within the batch', () => {
        const [, second] = findImportDuplicates(
            [card('bank', 'side of a river'), card('bank', 'place for money')],
            []
        );
        expect(second).toMatchObject({
            kind: 'sameTerm',
            source: 'batch',
            autoDeselect: false,
        });
    });

    it('only chips reversed cards (Anki "and reversed" decks)', () => {
        expect(
            findImportDuplicates(
                [card('dog', 'perro')],
                [card('perro', 'dog')]
            )[0]
        ).toMatchObject({ kind: 'reversed', autoDeselect: false });
        expect(
            findImportDuplicates(
                [card('perro', 'dog'), card('dog', 'perro')],
                []
            )[1]
        ).toMatchObject({
            kind: 'reversed',
            source: 'batch',
            autoDeselect: false,
        });
    });

    it('chips typo and accent variants that share a definition', () => {
        const existing = [
            card('Photosynthesis', 'How plants turn light into sugar'),
            card('Mitochondria', 'Powerhouse of the cell'),
            card('Abraham Lincoln', '16th US president'),
            card('colour', 'Farbe'),
            card('café', 'coffee'),
        ];
        expect(
            kindsAgainst(existing, [
                card('Photosynthsis', 'How plants turn light into sugar.'),
                card('Mitochondira', 'powerhouse of the cell'),
                card('Abraham Lincon', '16th US President'),
                card('color', 'Farbe'),
                card('cafe', 'Coffee'),
            ])
        ).toEqual(['similar', 'similar', 'similar', 'similar', 'similar']);
        expect(
            findImportDuplicates([card('cafe', 'coffee')], existing)[0]
                ?.autoDeselect
        ).toBe(false);
    });

    it('does not flag contrast pairs', () => {
        const existing = [
            card('año', 'year'),
            card('él', 'he'),
            card('complement', 'something that completes'),
            card('stationary', 'not moving'),
            card('affect', 'to influence (verb)'),
            card('perro', 'dog'),
            card('C', 'a systems programming language'),
            card('C', 'a language'),
            card('mitosis', 'cell division producing two identical cells'),
        ];
        expect(
            kindsAgainst(existing, [
                card('ano', 'anus'),
                card('el', 'the'),
                card('compliment', 'a polite expression of praise'),
                card('stationery', 'writing materials'),
                card('effect', 'a result (noun)'),
                card('pero', 'but'),
                card('C++', 'a systems programming language with classes'),
                card('C#', 'a language'),
                card('meiosis', 'cell division producing four gametes'),
            ])
        ).toEqual([null, null, null, null, null, null, null, null, null]);
    });

    it('does not flag inflections that share a translation', () => {
        expect(
            kindsAgainst(
                [
                    card('niño', 'child'),
                    card('gato', 'cat'),
                    card('profesor', 'teacher'),
                ],
                [
                    card('niña', 'child'),
                    card('gatos', 'cat'),
                    card('profesora', 'teacher'),
                ]
            )
        ).toEqual([null, null, null]);
    });

    it('picks the strongest match: a batch exact beats an existing reverse', () => {
        const matches = findImportDuplicates(
            [card('dog', 'perro'), card('dog', 'perro')],
            [card('perro', 'dog')]
        );
        expect(matches[1]).toEqual({
            kind: 'exact',
            source: 'batch',
            matchIndex: 0,
            autoDeselect: true,
        });
    });

    it('skips cards with images for the new kinds', () => {
        expect(
            findImportDuplicates(
                [
                    withImage('Name this bone', 'femur'),
                    withImage('Name this bone', 'femur'),
                ],
                []
            )
        ).toEqual([null, null]);
        expect(
            findImportDuplicates(
                [card('perro', 'dog')],
                [withImage('dog', 'perro')]
            )
        ).toEqual([null]);
    });

    it('ignores a definition shared by too many cards', () => {
        const existing = Array.from({ length: MAX_BUCKET_SIZE + 1 }, (_, i) =>
            card(`word${i}abc`, 'verb')
        );
        expect(
            findImportDuplicates([card('word1abd', 'verb')], existing)
        ).toEqual([null]);
    });
});

describe('findEditorDuplicates', () => {
    it('hints both cards of a pair', () => {
        const first = card('Osmosis', 'water through a membrane');
        const other = card('Diffusion', 'spread of particles');
        const second = card('osmosis', 'Water through a membrane');
        const hints = findEditorDuplicates([first, other, second]);
        expect(hints.get(first.cardUUID)).toEqual({
            matchUUID: second.cardUUID,
            kind: 'exact',
        });
        expect(hints.get(second.cardUUID)).toEqual({
            matchUUID: first.cardUUID,
            kind: 'exact',
        });
        expect(hints.has(other.cardUUID)).toBe(false);
    });

    it('matches trimmed terms regardless of case and ignores whitespace-only terms', () => {
        const first = card('  Photosynthesis  ', 'definition one');
        const second = card('PHOTOSYNTHESIS', 'definition two');
        const blank = card('  ', 'definition three');
        const otherBlank = card('\t', 'definition four');

        expect(
            findEditorDuplicates([first, second, blank, otherBlank])
        ).toEqual(
            new Map([
                [
                    first.cardUUID,
                    { matchUUID: second.cardUUID, kind: 'sameTerm' },
                ],
                [
                    second.cardUUID,
                    { matchUUID: first.cardUUID, kind: 'sameTerm' },
                ],
            ])
        );
    });

    it('keeps the strongest kind when a card has several twins', () => {
        const a = card('dog', 'perro');
        const b = card('perro', 'dog');
        const c = card('dog', 'perro');
        const hints = findEditorDuplicates([a, b, c]);
        expect(hints.get(a.cardUUID)?.kind).toBe('exact');
        expect(hints.get(c.cardUUID)?.kind).toBe('exact');
        expect(hints.get(b.cardUUID)?.kind).toBe('reversed');
    });

    it('skips cards with images and empty cards', () => {
        const hints = findEditorDuplicates([
            withImage('Identify this', 'structure'),
            withImage('Identify this', 'structure'),
            card('', ''),
            card('', ''),
        ]);
        expect(hints.size).toBe(0);
    });

    it('stays fast on a large vocabulary deck', () => {
        const verbs = [
            'run',
            'walk',
            'eat',
            'drink',
            'read',
            'write',
            'speak',
            'sleep',
        ];
        const cards = Array.from({ length: 2000 }, (_, i) =>
            card(`to ${verbs[i % verbs.length]} ${i}`, `the meaning ${i}`)
        );
        const start = performance.now();
        findEditorDuplicates(cards);
        findImportDuplicates(cards, cards);
        expect(performance.now() - start).toBeLessThan(2000);
    });
});

describe('cards that carry imported media', () => {
    const match = (
        ...entries: [term: string, definition: string, media?: unknown][]
    ) => {
        const cards = entries.map(([term, definition]) =>
            card(term, definition)
        );
        const files = new Map(
            entries.flatMap(([, , media], i) =>
                media
                    ? [
                          [
                              cards[i]!.cardUUID as string,
                              media as ReturnType<typeof cardMedia>,
                          ] as const,
                      ]
                    : []
            )
        );
        return findImportDuplicates(matchableCards(cards, files), []).map(
            (found) => found && [found.kind, found.autoDeselect]
        );
    };

    it.each([
        [
            'different pictures on the term',
            [
                ['Name it', 'cat', cardMedia('term', 'a.png')],
                ['Name it', 'cat', cardMedia('term', 'b.png')],
            ],
            null,
        ],
        [
            'different pictures on the definition',
            [
                ['cat', 'x', cardMedia('definition', 'a.png')],
                ['cat', 'x', cardMedia('definition', 'b.png')],
            ],
            ['sameTerm', false],
        ],
        [
            'the same picture',
            [
                ['', 'cat', cardMedia('term', 'a.png')],
                ['', 'cat', cardMedia('term', 'a.png')],
            ],
            ['exact', true],
        ],
        [
            'the picture on the other side',
            [
                ['', 'cat', cardMedia('term', 'a.png')],
                ['cat', '', cardMedia('definition', 'a.png')],
            ],
            ['reversed', false],
        ],
        [
            'a picture on only one of them',
            [
                ['Name it', 'cat'],
                ['Name it', 'cat', cardMedia('term', 'a.png')],
            ],
            null,
        ],
    ] as [string, [string, string, unknown?][], unknown][])(
        'compares two cards with %s',
        (_name, entries, expected) => {
            expect(match(...entries)).toEqual([null, expected]);
        }
    );
});
