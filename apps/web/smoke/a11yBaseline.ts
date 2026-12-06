// Known axe violations per scanned state, so the smoke scan fails only on new
// ones. Each entry allows up to `max` nodes for a rule and names the issue
// that will fix them. Lower `max` (or delete the entry) as fixes land.
export type BaselineEntry = Record<string, { max: number; issue: string }>;

export type Violation = { id: string; nodes: unknown[] };

export type Regression = { rule: string; count: number; max: number };
export type Stale = { rule: string; count: number; max: number; issue: string };

/**
 * Splits a scan's violations against one state's baseline:
 * - regressions: a rule the baseline doesn't allow, or more nodes than `max`.
 * - stale: an allowed rule now under its `max` (including gone entirely),
 *   so the baseline can be tightened.
 */
export const compareToBaseline = (
    violations: Violation[],
    entry: BaselineEntry = {}
): { regressions: Regression[]; stale: Stale[] } => {
    const counts = new Map<string, number>();
    for (const v of violations) {
        counts.set(v.id, (counts.get(v.id) ?? 0) + v.nodes.length);
    }
    const regressions: Regression[] = [];
    for (const [rule, count] of counts) {
        const max = entry[rule]?.max ?? 0;
        if (count > max) regressions.push({ rule, count, max });
    }
    const stale: Stale[] = [];
    for (const [rule, { max, issue }] of Object.entries(entry)) {
        const count = counts.get(rule) ?? 0;
        if (count < max) stale.push({ rule, count, max, issue });
    }
    return { regressions, stale };
};
