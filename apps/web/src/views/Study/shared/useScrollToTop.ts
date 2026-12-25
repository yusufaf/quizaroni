import { useLayoutEffect, useRef } from 'react';

// Returns the ref for the scrolling study page; a new key scrolls it to the top.
export const useScrollToTop = (key: string) => {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (ref.current) ref.current.scrollTop = 0;
    }, [key]);
    return ref;
};
