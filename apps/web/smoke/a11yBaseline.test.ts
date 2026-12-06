import { describe, expect, it } from 'vite-plus/test';
import { compareToBaseline, type Violation } from './a11yBaseline';

const violation = (id: string, nodes: number): Violation => ({
    id,
    nodes: Array.from({ length: nodes }, () => ({})),
});

describe('compareToBaseline', () => {
    it('passes a clean scan with no baseline', () => {
        expect(compareToBaseline([])).toEqual({ regressions: [], stale: [] });
    });

    it('flags a rule the baseline does not allow', () => {
        const { regressions } = compareToBaseline([violation('region', 2)], {
            'color-contrast': { max: 3, issue: '#454' },
        });
        expect(regressions).toEqual([{ rule: 'region', count: 2, max: 0 }]);
    });

    it('allows up to max nodes and flags more', () => {
        const entry = { 'color-contrast': { max: 3, issue: '#454' } };
        expect(
            compareToBaseline([violation('color-contrast', 3)], entry)
                .regressions
        ).toEqual([]);
        expect(
            compareToBaseline([violation('color-contrast', 4)], entry)
                .regressions
        ).toEqual([{ rule: 'color-contrast', count: 4, max: 3 }]);
    });

    it('reports an allowed rule that dropped below its max as stale', () => {
        const { regressions, stale } = compareToBaseline(
            [violation('color-contrast', 1)],
            {
                'color-contrast': { max: 3, issue: '#454' },
                region: { max: 2, issue: '#499' },
            }
        );
        expect(regressions).toEqual([]);
        expect(stale).toEqual([
            { rule: 'color-contrast', count: 1, max: 3, issue: '#454' },
            { rule: 'region', count: 0, max: 2, issue: '#499' },
        ]);
    });
});
