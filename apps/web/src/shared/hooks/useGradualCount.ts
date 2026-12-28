import { startTransition, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

// The first step fills a screen. Each later one is a separate render that
// React can split up, but its commit can't be split, so keep it small.
const FIRST = 40;
const STEP = 80;

/**
 * How many of `total` items to render now. Grows to all of them in short
 * steps, so a long list doesn't freeze the page while it renders. A new
 * `view` (another tab, search or order of the list) starts over.
 */
export default function useGradualCount(total: number, view: string): number {
    const [grown, setGrown] = useState({ view, count: FIRST });
    const count = grown.view === view ? grown.count : FIRST;

    useEffect(() => {
        // Even when this view fits in the first step: otherwise the last
        // view's count stays, and going back to it renders everything at once.
        if (grown.view !== view) {
            setGrown({ view, count: FIRST });
            return;
        }
        if (count >= total) return;
        startTransition(() => setGrown({ view, count: count + STEP }));
    }, [grown.view, view, count, total]);

    useEffect(() => {
        // A printout must have every item, so render the rest before the
        // browser lays the page out.
        const showAll = () =>
            flushSync(() => setGrown({ view, count: Infinity }));
        window.addEventListener('beforeprint', showAll);
        return () => window.removeEventListener('beforeprint', showAll);
    }, [view]);

    return count;
}
