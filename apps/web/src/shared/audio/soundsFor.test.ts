import { describe, expect, it } from 'vite-plus/test';
import type { CardFileMetadata } from 'shared/types';
import { soundsFor } from './soundsFor';

const clip = (key: string) => ({ key }) as CardFileMetadata;

describe('soundsFor', () => {
    it('plays a clip instead of reading the text', () => {
        const a = clip('a');
        expect(
            soundsFor({ clips: [a], text: 'hola', readAloud: true })
        ).toEqual([{ kind: 'clip', clip: a, fallback: 'hola' }]);
    });

    it('plays every clip in order, with one fallback between them', () => {
        const [a, b] = [clip('a'), clip('b')];
        expect(
            soundsFor({ clips: [a, b], text: 'hola', readAloud: true })
        ).toEqual([
            { kind: 'clip', clip: a, fallback: 'hola' },
            { kind: 'clip', clip: b },
        ]);
    });

    it('reads the text of a side without a clip', () => {
        expect(
            soundsFor({ clips: [], text: ' hola ', readAloud: true })
        ).toEqual([{ kind: 'speech', text: 'hola' }]);
    });

    it('leaves out hints in parentheses when the language is known', () => {
        const read = (text: string, lang?: string) =>
            soundsFor({ clips: [], text, readAloud: true, lang });
        expect(read('dormir (o-ue) bien', 'es')).toEqual([
            { kind: 'speech', text: 'dormir bien', lang: 'es' },
        ]);
        expect(read('(yo)', 'es')).toEqual([
            { kind: 'speech', text: '(yo)', lang: 'es' },
        ]);
        expect(read('食べる（たべる）', 'ja')).toMatchObject([
            { text: '食べる' },
        ]);
        expect(read('a (b (c)) d', 'es')).toMatchObject([{ text: 'a d' }]);
        expect(read('f(x)')).toEqual([{ kind: 'speech', text: 'f(x)' }]);
    });

    it('never reads a side that may not be read aloud', () => {
        const a = clip('a');
        expect(
            soundsFor({ clips: [], text: 'hola', readAloud: false })
        ).toEqual([]);
        expect(
            soundsFor({ clips: [a], text: 'hola', readAloud: false })
        ).toEqual([{ kind: 'clip', clip: a }]);
    });

    it('is silent when there is nothing to say', () => {
        expect(soundsFor({ clips: [], text: '  ', readAloud: true })).toEqual(
            []
        );
    });
});
