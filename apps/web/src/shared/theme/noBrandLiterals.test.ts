import { describe, expect, it } from 'vite-plus/test';

const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
});

// Quizaroni gold (shared/theme/pasta.ts), the orange before it (#ffa000 and its
// shades, with or without an alpha byte) and the near-oranges that replaced, in
// comma or CSS4 space syntax.
const BRAND =
    /\b255[,\s]+1(52|60|65)[,\s]+0\b|\b253[,\s]+187[,\s]+45\b|#(?:ff(?:a000|9800|a500|8f00|d149|d777)|c67100|fdbb2d|e39300|d98a00)(?:[0-9a-f]{2})?\b/i;

// The theme itself and the Landing page may use brand literals anywhere.
const ALLOWED_DIRS = [/^\/src\/shared\/theme\//, /^\/src\/views\/Landing\//];

const hits = () =>
    Object.entries(sources)
        .filter(([path]) => !ALLOWED_DIRS.some((dir) => dir.test(path)))
        .flatMap(([path, source]) =>
            source
                .split('\n')
                .flatMap((line, i) =>
                    BRAND.test(line) ? [`${path}:${i + 1}: ${line.trim()}`] : []
                )
        );

describe('brand colour literals', () => {
    it('scans the app sources', () => {
        expect(Object.keys(sources)).toContain(
            '/src/views/NavBar/NavStyles.tsx'
        );
        expect(Object.keys(sources).length).toBeGreaterThan(300);
    });

    it.each([
        'rgba(255,160,0,0.1)',
        'rgba(255, 152, 0, 0.12)',
        'rgba(255, 165, 0, 0.3)',
        'rgb(255 160 0 / 0.2)',
        '#FFA000',
        '#ffa00033',
        '#ff9800',
        '#c67100',
        '#FDBB2D',
        'rgba(253, 187, 45, 0.2)',
    ])('matches %s', (value) => {
        expect(BRAND.test(value)).toBe(true);
    });

    it.each([
        '#FFB74D',
        'rgba(255, 107, 107, 0.1)',
        'rgba(25, 118, 210, 0.08)',
    ])('ignores %s', (value) => {
        expect(BRAND.test(value)).toBe(false);
    });

    it('only the theme and the landing page use brand literals', () => {
        expect(hits()).toEqual([]);
    });
});
