import { describe, it, expect } from 'vite-plus/test';
import {
    type AnkiNotetype,
    cardFields,
    clozeFields,
    conditionalOnlyFields,
    protoNumber,
    protoString,
    readProto,
    templateRefs,
} from './ankiNotetypes';

const ANSWER = '{{FrontSide}}\n\n<hr id=answer>\n\n';

const notetype = (
    fieldNames: string[],
    templates: [qfmt: string, afmt: string][],
    cloze = false
): AnkiNotetype => ({
    cloze,
    imageOcclusion: false,
    fieldNames,
    templates: new Map(
        templates.map(([qfmt, afmt], ord) => [ord, { qfmt, afmt }])
    ),
});

const BASIC = notetype(['Front', 'Back'], [['{{Front}}', `${ANSWER}{{Back}}`]]);
const BASIC_REVERSED = notetype(
    ['Front', 'Back'],
    [
        ['{{Front}}', `${ANSWER}{{Back}}`],
        ['{{Back}}', `${ANSWER}{{Front}}`],
    ]
);
const OPTIONAL_REVERSED = notetype(
    ['Front', 'Back', 'Add Reverse'],
    [
        ['{{Front}}', `${ANSWER}{{Back}}`],
        ['{{#Add Reverse}}{{Back}}{{/Add Reverse}}', `${ANSWER}{{Front}}`],
    ]
);
const TYPING = notetype(
    ['Front', 'Back'],
    [
        [
            '{{Front}}\n\n{{type:Back}}',
            '{{Front}}\n\n<hr id=answer>\n\n{{type:Back}}',
        ],
    ]
);
const VOCAB = notetype(
    ['Meaning', 'Expression', 'Reading'],
    [
        [
            '{{Expression}}',
            '{{FrontSide}}<hr id=answer>{{Reading}}<br>{{Meaning}}',
        ],
    ]
);
const CLOZE = notetype(
    ['Text', 'Back Extra'],
    [['{{cloze:Text}}', '{{cloze:Text}}<br>\n{{Back Extra}}']],
    true
);
const IMAGE_OCCLUSION = notetype(
    ['Occlusion', 'Image', 'Header', 'Back Extra', 'Comments'],
    [
        [
            '{{#Header}}<div>{{Header}}</div>{{/Header}}<div style="display: none">{{cloze:Occlusion}}</div>',
            '{{#Header}}<div>{{Header}}</div>{{/Header}}<div style="display: none">{{cloze:Occlusion}}</div>{{Back Extra}}',
        ],
    ],
    true
);

describe('readProto', () => {
    it('reads varint fields', () => {
        const fields = readProto(new Uint8Array([0x08, 0x01, 0x48, 0x06]));
        expect(protoNumber(fields, 1)).toBe(1);
        expect(protoNumber(fields, 9)).toBe(6);
        expect(protoNumber(fields, 2)).toBe(0);
    });

    it('reads a multi-byte varint', () => {
        expect(
            protoNumber(readProto(new Uint8Array([0x08, 0xac, 0x02])), 1)
        ).toBe(300);
    });

    it('reads strings and skips fixed-width fields', () => {
        const fields = readProto(
            new Uint8Array([
                0x0a, 0x02, 0x68, 0x69, 0x11, 1, 2, 3, 4, 5, 6, 7, 8, 0x1d, 1,
                2, 3, 4, 0x12, 0x00,
            ])
        );
        expect(protoString(fields, 1)).toBe('hi');
        expect(protoString(fields, 2)).toBe('');
        expect(protoString(fields, 3)).toBe('');
    });

    it('throws on truncated input', () => {
        expect(() => readProto(new Uint8Array([0x0a, 0x05, 0x68]))).toThrow();
        expect(() => readProto(new Uint8Array([0x08, 0x80]))).toThrow();
    });
});

describe('templateRefs', () => {
    it('classifies references as Anki does', () => {
        expect(
            templateRefs(
                '{{Front}}<!-- {{Hidden}} -->{{#Add Reverse}}{{Back}}{{/Add Reverse}}{{type:Back}}{{hint:furigana:Notes}}'
            )
        ).toEqual([
            { field: 'Front', filters: [], conditional: false },
            { field: 'Add Reverse', filters: [], conditional: true },
            { field: 'Back', filters: [], conditional: false },
            { field: 'Add Reverse', filters: [], conditional: true },
            { field: 'Back', filters: ['type'], conditional: false },
            {
                field: 'Notes',
                filters: ['hint', 'furigana'],
                conditional: false,
            },
        ]);
    });
});

describe('cardFields', () => {
    it('maps stock note types', () => {
        expect(cardFields(BASIC, 0)).toEqual({ front: [0], back: [1] });
        expect(cardFields(BASIC_REVERSED, 1)).toEqual({
            front: [1],
            back: [0],
        });
        expect(cardFields(OPTIONAL_REVERSED, 1)).toEqual({
            front: [1],
            back: [0],
        });
        expect(cardFields(TYPING, 0)).toEqual({ front: [0], back: [1] });
    });

    it('maps a custom note type through its template', () => {
        expect(cardFields(VOCAB, 0)).toEqual({ front: [1], back: [2, 0] });
    });

    it('falls back to positions without usable references', () => {
        const empty = notetype(['A', 'B'], [['Static', 'Static too']]);
        expect(cardFields(empty, 0)).toEqual({ front: [0], back: [1] });
        expect(cardFields(BASIC, 5)).toEqual({ front: [0], back: [1] });
    });
});

describe('clozeFields and conditionalOnlyFields', () => {
    it('finds the cloze field', () => {
        expect(clozeFields(CLOZE)).toEqual([0]);
        expect(clozeFields(IMAGE_OCCLUSION)).toEqual([0]);
        expect(clozeFields(notetype([], []))).toEqual([0]);
    });

    it('finds fields only used as flags', () => {
        expect(conditionalOnlyFields(OPTIONAL_REVERSED)).toEqual(new Set([2]));
        expect(conditionalOnlyFields(IMAGE_OCCLUSION)).toEqual(new Set());
        expect(conditionalOnlyFields(BASIC)).toEqual(new Set());
    });
});
