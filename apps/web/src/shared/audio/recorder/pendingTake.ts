import { useSyncExternalStore } from 'react';

let pending = false;
const listeners = new Set<() => void>();

/** Set while a recording is being made or hasn't been added yet. */
export const setTakePending = (value: boolean): void => {
    pending = value;
    listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** Whether leaving the page would lose a recording. */
export const useTakePending = (): boolean =>
    useSyncExternalStore(subscribe, () => pending);
