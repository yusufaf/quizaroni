import { describe, it, expect } from 'vite-plus/test';
import {
    clozeNumbers,
    joinClozeAnswers,
    parseClozes,
    renderCloze,
} from './ankiCloze';

describe('ankiCloze', () => {
    it('makes one card per cloze number, blanking only its own deletions', () => {
        const text = '{{c1::Paris}} is the capital of {{c2::France}}';
        expect(clozeNumbers(text)).toEqual([1, 2]);
        expect(renderCloze(text, 1)).toEqual({
            question: '[...] is the capital of France',
            answers: ['Paris'],
        });
        expect(renderCloze(text, 2)).toEqual({
            question: 'Paris is the capital of [...]',
            answers: ['France'],
        });
    });

    it('shows a hint in the blank', () => {
        expect(renderCloze('{{c1::Paris::city}}', 1)).toEqual({
            question: '[city]',
            answers: ['Paris'],
        });
    });

    it('starts the hint at the first ::, as Anki does', () => {
        expect(renderCloze('{{c1::Paris::capital::city}}', 1)).toEqual({
            question: '[capital::city]',
            answers: ['Paris'],
        });
    });

    it('renders an empty hint as an empty blank, as Anki does', () => {
        expect(renderCloze('{{c1::Paris::}}', 1)).toEqual({
            question: '[]',
            answers: ['Paris'],
        });
    });

    it('keeps a single } inside a deletion and a stray }} outside one', () => {
        expect(renderCloze('{{c1::a}b}}', 1)?.answers).toEqual(['a}b']);
        expect(renderCloze('{{c1::{1, 2} }}', 1)?.answers).toEqual(['{1, 2} ']);
        expect(renderCloze('x }} {{c1::y}}', 1)).toEqual({
            question: 'x }} [...]',
            answers: ['y'],
        });
    });

    it('keeps multi-line content in a deletion', () => {
        expect(renderCloze('{{c1::line one<br>line two}}', 1)?.answers).toEqual(
            ['line one<br>line two']
        );
        expect(renderCloze('{{c1::one\ntwo}} end', 1)).toEqual({
            question: '[...] end',
            answers: ['one\ntwo'],
        });
    });

    it('keeps HTML around and inside a deletion', () => {
        expect(renderCloze('<b>{{c1::<i>bold</i>}}</b> text', 1)).toEqual({
            question: '<b>[...]</b> text',
            answers: ['<i>bold</i>'],
        });
    });

    it('handles }} inside MathJax', () => {
        expect(renderCloze('\\(x^{ {{c1::2}} }\\)', 1)).toEqual({
            question: '\\(x^{ [...] }\\)',
            answers: ['2'],
        });
        expect(renderCloze('{{c1::\\(e^{x^{2}}\\)}} end', 1)).toEqual({
            question: '[...] end',
            answers: ['\\(e^{x^{2}}\\)'],
        });
        expect(renderCloze('{{c1::a \\( b}} end', 1)).toEqual({
            question: '[...] end',
            answers: ['a \\( b'],
        });
    });

    it('puts a deletion with several ordinals on each of their cards', () => {
        const text = '{{c1,2::x}} {{c2::y}}';
        expect(clozeNumbers(text)).toEqual([1, 2]);
        expect(renderCloze(text, 1)).toEqual({
            question: '[...] y',
            answers: ['x'],
        });
        expect(renderCloze(text, 2)).toEqual({
            question: '[...] [...]',
            answers: ['x', 'y'],
        });
    });

    it('handles nested deletions', () => {
        const text = '{{c1::Canberra was founded in {{c2::1913}}}}';
        expect(clozeNumbers(text)).toEqual([1, 2]);
        expect(renderCloze(text, 1)).toEqual({
            question: '[...]',
            answers: ['Canberra was founded in 1913'],
        });
        expect(renderCloze(text, 2)).toEqual({
            question: 'Canberra was founded in [...]',
            answers: ['1913'],
        });
    });

    it('ignores c0, an absent number and an unclosed deletion', () => {
        expect(clozeNumbers('{{c0::x}} {{c1::y}}')).toEqual([1]);
        expect(renderCloze('{{c1::y}}', 3)).toBeNull();
        expect(clozeNumbers('{{c1::abc')).toEqual([]);
        expect(parseClozes('{{c::x}}')).toEqual(['{{c::x', '}}']);
    });

    it('joins answers as Anki type-the-answer does', () => {
        expect(joinClozeAnswers(['x', 'x'])).toBe('x');
        expect(joinClozeAnswers(['a', 'b'])).toBe('a, b');
        expect(joinClozeAnswers([])).toBe('');
    });
});
