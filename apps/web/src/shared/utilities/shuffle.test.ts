import { describe, expect, it } from 'vite-plus/test';
import { shuffle } from './shuffle';

describe('shuffle', () => {
    it('swaps each position with the index the random source picks', () => {
        expect(shuffle(['a', 'b', 'c'], () => 0)).toEqual(['b', 'c', 'a']);
        expect(shuffle(['a', 'b', 'c'], () => 0.999)).toEqual(['a', 'b', 'c']);
    });

    it('returns a new array and leaves the input untouched', () => {
        const input = Object.freeze(['a', 'b', 'c']);
        const result = shuffle(input, () => 0);
        expect(result).not.toBe(input);
        expect(input).toEqual(['a', 'b', 'c']);
    });

    it('returns a permutation of the input', () => {
        const range = Array.from({ length: 50 }, (_, i) => i);
        expect([...shuffle(range)].sort((a, b) => a - b)).toEqual(range);
        expect(shuffle([])).toEqual([]);
        expect(shuffle(['x'])).toEqual(['x']);
    });
});
