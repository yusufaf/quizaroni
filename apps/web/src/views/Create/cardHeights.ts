import { type RefObject, useEffect } from 'react';
import type { SortSlots } from './CardSorting';

// Cards laid out at a time. All of a large set at once would block the page.
const BATCH = 80;
// A scrollbar appearing isn't worth a new layout.
const MIN_WIDTH_CHANGE = 32;

/**
 * Lays cards out wherever they are. The browser remembers a card's height from
 * then on, so scrolling to it doesn't move the page. Without this it guesses
 * (see CardSlot). Returns a function that stops it.
 */
export const learnHeights = (
    cards: HTMLElement[],
    onDone?: () => void
): (() => void) => {
    for (const card of cards) card.style.contentVisibility = 'visible';
    // The height is stored at the end of the first frame.
    let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
            for (const card of cards) card.style.contentVisibility = '';
            onDone?.();
        });
    });
    return () => {
        cancelAnimationFrame(frame);
        for (const card of cards) card.style.contentVisibility = '';
    };
};

const top = (card: HTMLElement) => card.getBoundingClientRect().top;

/** Learns the heights again when the list gets wider or narrower. */
export const useHeightsAtWidth = (
    list: RefObject<HTMLElement>,
    slots: SortSlots
) => {
    useEffect(() => {
        if (!list.current || typeof ResizeObserver === 'undefined') return;
        let width = list.current.clientWidth;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let stop: (() => void) | undefined;

        const learnFrom = (cards: HTMLElement[], start: number) => {
            const batch = cards.slice(start, start + BATCH);
            if (batch.length === 0) return;
            // Keep what is on screen in place while cards above it change.
            const inView = cards.find(
                (card) => card.isConnected && top(card) >= 0
            );
            const before = inView && top(inView);
            stop = learnHeights(batch, () => learnFrom(cards, start + BATCH));
            if (inView && before !== undefined && before < innerHeight) {
                const moved = top(inView) - before;
                if (moved) scrollBy({ top: moved, behavior: 'instant' });
            }
        };

        const observer = new ResizeObserver(([entry]) => {
            const now = entry!.contentRect.width;
            if (Math.abs(now - width) < MIN_WIDTH_CHANGE) return;
            width = now;
            clearTimeout(timer);
            timer = setTimeout(() => {
                stop?.();
                const cards = [...slots.values()]
                    .sort((a, b) => a.at - b.at)
                    .flatMap(({ card }) => card ?? []);
                learnFrom(cards, 0);
            }, 200);
        });
        observer.observe(list.current);
        return () => {
            observer.disconnect();
            clearTimeout(timer);
            stop?.();
        };
    }, [list, slots]);
};
