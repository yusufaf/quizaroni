// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';

// The "leaving" flag is module state, so every test gets a fresh module.
let unload: typeof import('./guardUnload');
let stops: (() => void)[] = [];

beforeEach(async () => {
    vi.resetModules();
    unload = await import('./guardUnload');
});

afterEach(() => {
    for (const stop of stops) stop();
    stops = [];
});

const guard = () => {
    const stop = unload.guardUnload();
    stops.push(stop);
    return stop;
};

const unloadAsks = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
};

describe('guardUnload', () => {
    it('asks before unloading until the guard is stopped', () => {
        const stop = guard();
        expect(unloadAsks()).toBe(true);
        stop();
        expect(unloadAsks()).toBe(false);
    });

    it("doesn't ask once leaving was chosen", () => {
        guard();
        unload.leaveWithoutAsking();
        expect(unloadAsks()).toBe(false);
    });
});
