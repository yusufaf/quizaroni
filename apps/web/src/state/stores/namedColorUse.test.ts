// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vite-plus/test';
import { NAMED_COLOR_USE_MAX, useNamedColorUse } from './namedColorUse';

const used = (userId: string) => useNamedColorUse.getState().byUser[userId];
const record = (userId: string, ...names: string[]) =>
    names.forEach((name) =>
        useNamedColorUse.getState().recordUse(userId, name)
    );

beforeEach(() => {
    useNamedColorUse.setState(useNamedColorUse.getInitialState(), true);
});

it('lists the last used name first, once', () => {
    record('u1', 'a', 'b', 'a');
    expect(used('u1')).toEqual(['a', 'b']);
});

it('keeps accounts apart', () => {
    record('u1', 'a');
    record('u2', 'b');
    expect(used('u1')).toEqual(['a']);
    expect(used('u2')).toEqual(['b']);
});

it('forgets the oldest names past the limit', () => {
    record(
        'u1',
        ...Array.from({ length: NAMED_COLOR_USE_MAX + 1 }, (_, i) => `c${i}`)
    );
    expect(used('u1')).toHaveLength(NAMED_COLOR_USE_MAX);
    expect(used('u1')).not.toContain('c0');
});
