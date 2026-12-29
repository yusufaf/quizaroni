import { type RefObject, useEffect } from 'react';
import type { SortSlots } from './CardSorting';

// Cards laid out at a time. All of a large set at once would block the page.
const BATCH = 80;
// A scrollbar appearing isn't worth a new layout.
const MIN_WIDTH_CHANGE = 32;

// The last pass over each card. An earlier one mustn't end it.
const passes = new WeakMap<HTMLElement, symbol>();

/**
 * Lays cards out wherever they are. The browser remembers a card's height from
 * then on, so scrolling to it doesn't move the page. Without this it guesses
 * (see CardSlot). Returns a function that stops it.
 */
export const learnHeights = (
    cards: HTMLElement[],
    onDone?: () => void
): (() => void) => {
    const pass = Symbol();
    for (const card of cards) {
        passes.set(card, pass);
        card.style.contentVisibility = 'visible';
    }
    const end = () => {
        for (const card of cards) {
            if (passes.get(card) === pass) card.style.contentVisibility = '';
        }
    };
    // The height is stored at the end of the first frame.
    let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
            end();
            onDone?.();
        });
    });
    return () => {
        cancelAnimationFrame(frame);
        end();
    };
};

/**
 * How far down the screen the cards are, read from an edge that only what is
 * above it can move. Call the result again to read the same edge.
 */
export const placeOnScreen = (
    cards: HTMLElement[]
): (() => number) | undefined => {
    const present = cards.filter((card) => card.isConnected);
    const card =
        present.find((card) => card.getBoundingClientRect().bottom > 0) ??
        present.at(-1);
    if (!card) return undefined;
    // The top of a card that starts above the screen is out of sight.
    const edge = card.getBoundingClientRect().top < 0 ? 'bottom' : 'top';
    return () => card.getBoundingClientRect()[edge];
};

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
            const place = placeOnScreen(cards);
            const before = place?.();
            stop = learnHeights(batch, () => learnFrom(cards, start + BATCH));
            if (place && before !== undefined) {
                const moved = place() - before;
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
