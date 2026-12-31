import { useSyncExternalStore } from 'react';

// What the person last chose, for every GIF, until the page reloads.
let choice: 'play' | 'pause' | undefined;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const choose = (next: typeof choice) => {
    choice = next;
    for (const listener of listeners) listener();
};

export const resetGifPlayback = () => choose(undefined);

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

const subscribeToMotion = (listener: () => void) => {
    const query = window.matchMedia?.(REDUCED_MOTION);
    query?.addEventListener('change', listener);
    return () => query?.removeEventListener('change', listener);
};

const prefersReducedMotion = () =>
    window.matchMedia?.(REDUCED_MOTION).matches ?? false;

/** Whether GIFs play now, and a function that switches between the two. */
export const useGifPlayback = (): { playing: boolean; toggle: () => void } => {
    const chosen = useSyncExternalStore(subscribe, () => choice);
    // Not framer-motion's hook, which misses a change while the app is open.
    const reducedMotion = useSyncExternalStore(
        subscribeToMotion,
        prefersReducedMotion
    );
    const playing = chosen ? chosen === 'play' : !reducedMotion;
    return { playing, toggle: () => choose(playing ? 'pause' : 'play') };
};
