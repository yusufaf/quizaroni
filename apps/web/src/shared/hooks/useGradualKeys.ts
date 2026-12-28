import {
    startTransition,
    useEffect,
    useLayoutEffect,
    useMemo,
    useState,
} from 'react';
import { flushSync } from 'react-dom';

// Always rendered: these fill a screen. The rest come in steps. Each step is a
// separate render that React can split up, but its commit can't be split, so
// keep it small.
const FIRST = 40;
const STEP = 80;

/**
 * Which items of a long list to render now, by key. Grows to all of them in
 * short steps, so the list doesn't freeze the page while it renders. An item
 * that is on the page stays there for as long as the list has it: a search or
 * a new order only adds what is missing.
 */
export default function useGradualKeys(keys: string[]): Set<string> {
    const [onPage, setOnPage] = useState(() => new Set<string>());
    const shown = useMemo(
        () => new Set(keys.filter((key, i) => i < FIRST || onPage.has(key))),
        [keys, onPage]
    );

    const recorded =
        shown.size === onPage.size &&
        [...shown].every((key) => onPage.has(key));

    // Before anything else can render: an item that just left the list must be
    // forgotten before the list can bring it back, or everything that comes
    // back would render at once.
    useLayoutEffect(() => {
        if (!recorded) setOnPage(shown);
    }, [recorded, shown]);

    useEffect(() => {
        if (!recorded) return;
        const missing = keys.filter((key) => !shown.has(key)).slice(0, STEP);
        if (missing.length === 0) return;
        startTransition(() => setOnPage(new Set([...shown, ...missing])));
    }, [recorded, keys, shown]);

    useEffect(() => {
        // A printout must have every item, so render the rest before the
        // browser lays the page out.
        const showAll = () => flushSync(() => setOnPage(new Set(keys)));
        window.addEventListener('beforeprint', showAll);
        return () => window.removeEventListener('beforeprint', showAll);
    }, [keys]);

    return shown;
}
