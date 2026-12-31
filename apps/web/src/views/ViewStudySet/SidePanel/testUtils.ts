import { vi } from 'vite-plus/test';

/** Makes the `lg` media query answer as on a wide or a narrow screen. */
export const stubWidth = (wide: boolean) =>
    vi.stubGlobal('matchMedia', (media: string) => ({
        matches: media.includes('min-width') && wide,
        media,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
    }));
