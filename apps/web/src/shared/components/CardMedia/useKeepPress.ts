import { useCallback, useRef } from 'react';

/**
 * Keeps a press from the card behind the buttons. A flashcard starts dragging
 * from a native listener, which stopping React's event wouldn't keep it from.
 * And a press that slides off a button before it ends is sent to the card as a
 * click, which would flip it.
 */
const keepPress = (press: Event) => {
    press.stopPropagation();
    const row = press.currentTarget as Node;
    const keepClick = (click: Event) => {
        if (!row.contains(click.target as Node)) click.stopPropagation();
    };
    // The click comes right after the release, before the timer.
    const release = () => setTimeout(done);
    const done = () => {
        window.removeEventListener('click', keepClick, true);
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', release, true);
    };
    window.addEventListener('click', keepClick, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
};

/** A ref for the element around the buttons. */
export const useKeepPress = () => {
    const current = useRef<HTMLElement | null>(null);
    return useCallback((node: HTMLElement | null) => {
        current.current?.removeEventListener('pointerdown', keepPress);
        node?.addEventListener('pointerdown', keepPress);
        current.current = node;
    }, []);
};
