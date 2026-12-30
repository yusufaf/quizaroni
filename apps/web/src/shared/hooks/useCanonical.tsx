import { useEffect, useRef } from 'react';

// index.html ships one canonical naming the home page, and only /view/* and
// textbook pages are rewritten server-side (apps/server/src/seo/pages.ts). Without this,
// every other route claims to be "/" and fails Lighthouse's canonical audit.
const isIndexable = (path: string) =>
    path === '/' ||
    path === '/explore' ||
    /^\/view\/[^/]+$/.test(path) ||
    // Not a book's chapters: most only repeat its own glossary.
    /^\/textbooks(?:\/[^/]+)?$/.test(path);

// React Router serves /explore/ and /explore alike; name one of them.
const normalize = (pathname: string) =>
    pathname.length > 1 ? pathname.replace(/\/+$/, '') || '/' : pathname;

export default function useCanonical(pathname: string) {
    // The first path this hook sees is the page the server sent, the only
    // one the server's noindex meta can speak for: it outlives SPA navigation.
    const servedPath = useRef(pathname);

    useEffect(() => {
        const path = normalize(pathname);
        let link = document.head.querySelector<HTMLLinkElement>(
            'link[rel="canonical"]'
        );
        // The server marks a private or missing set or book noindex and strips the
        // canonical; don't put one back.
        const noindexSet =
            pathname === servedPath.current &&
            document.head.querySelector(
                'meta[name="robots"][content*="noindex"]'
            );

        // Only the server knows whether a book's chapter is a language lesson,
        // which it lets search engines list by naming the page itself.
        const isServedLesson =
            pathname === servedPath.current &&
            /^\/textbooks\/[^/]+\/[^/]+$/.test(path) &&
            !!link &&
            new URL(link.href).pathname === path;

        if (!(isIndexable(path) || isServedLesson) || noindexSet) {
            link?.remove();
            return;
        }
        if (!link) {
            link = document.createElement('link');
            link.rel = 'canonical';
            document.head.appendChild(link);
        }
        // An instance has no fixed domain; it names itself.
        link.href = `${window.location.origin}${path}`;
    }, [pathname]);
}
