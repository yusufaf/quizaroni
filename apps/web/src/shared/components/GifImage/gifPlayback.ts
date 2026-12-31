import { useReducedMotion } from 'framer-motion';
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

/** Whether GIFs play now, and a function that switches between the two. */
export const useGifPlayback = (): { playing: boolean; toggle: () => void } => {
    const chosen = useSyncExternalStore(subscribe, () => choice);
    const reducedMotion = useReducedMotion();
    const playing = chosen ? chosen === 'play' : !reducedMotion;
    return { playing, toggle: () => choose(playing ? 'pause' : 'play') };
};
