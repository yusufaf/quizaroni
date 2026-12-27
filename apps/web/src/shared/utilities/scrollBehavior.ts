/** Smooth scrolling, or a jump for people who ask for reduced motion. */
export const scrollBehavior = (): ScrollBehavior =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth';
