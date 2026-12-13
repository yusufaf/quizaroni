import { describe, expect, it } from 'vite-plus/test';
import { chunk, fitsPaper, PAPER_MM, SLIPS_PER_PAGE } from './slipLayout';

describe('slip layout', () => {
    it('fits the printable area of Letter and A4', () => {
        expect(fitsPaper(PAPER_MM.letter)).toBe(true);
        expect(fitsPaper(PAPER_MM.a4)).toBe(true);
    });

    it('would not fit a smaller page', () => {
        expect(fitsPaper({ width: 148, height: 210 })).toBe(false);
    });

    it('puts ten slips on a page', () => {
        const slips = Array.from({ length: 31 }, (_, i) => i);
        expect(SLIPS_PER_PAGE).toBe(10);
        expect(chunk(slips.slice(0, 30), SLIPS_PER_PAGE)).toHaveLength(3);
        expect(chunk(slips, SLIPS_PER_PAGE).map((p) => p.length)).toEqual([
            10, 10, 10, 1,
        ]);
    });
});
