import { describe, expect, it } from 'vite-plus/test';
import { sortByRecentUse } from './namedColors';

const colors = (...names: string[]) =>
    names.map((name) => ({ name, color: '#123456' }));
const names = (list: { name: string }[]) => list.map(({ name }) => name);

describe('sortByRecentUse', () => {
    it('puts used colors first, then the others from new to old', () => {
        const sorted = sortByRecentUse(colors('a', 'b', 'c', 'd'), ['c', 'a']);
        expect(names(sorted)).toEqual(['c', 'a', 'd', 'b']);
    });

    it('ignores used names that no longer exist', () => {
        const sorted = sortByRecentUse(colors('a', 'b'), ['gone', 'a']);
        expect(names(sorted)).toEqual(['a', 'b']);
    });

    it('keeps two colors with the same name', () => {
        const sorted = sortByRecentUse(colors('a', 'b', 'a'), ['a']);
        expect(names(sorted)).toEqual(['a', 'a', 'b']);
    });

    it("doesn't change the list it was given", () => {
        const list = colors('a', 'b');
        sortByRecentUse(list, ['b']);
        expect(names(list)).toEqual(['a', 'b']);
    });
});
