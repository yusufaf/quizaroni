import { describe, expect, it } from 'vite-plus/test';
import notice from './palettes/NOTICE.md?raw';
import { ratio } from './contrast';
import {
    getThemeDefinition,
    THEME_FAMILIES,
    THEME_FAMILY_LABELS,
    THEMES,
} from './registry';
import { DARK_THEME_IDS, LIGHT_THEME_IDS } from './themeIds';

const DEFINITIONS = Object.values(THEMES);

const paletteModules = import.meta.glob<Record<string, unknown>>(
    './palettes/*.ts',
    { eager: true }
);

const paletteSources = Object.entries(
    import.meta.glob<string>('./palettes/*.ts', {
        query: '?raw',
        import: 'default',
        eager: true,
    })
).filter(([path]) => !path.endsWith('/define.ts'));

const leaves = (value: unknown): unknown[] =>
    value !== null && typeof value === 'object'
        ? Object.values(value).flatMap(leaves)
        : [value];

describe('theme registry', () => {
    it('keys every definition by its own id, with no duplicates', () => {
        for (const [key, def] of Object.entries(THEMES)) {
            expect(def.id).toBe(key);
        }
        const ids = DEFINITIONS.map((def) => def.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('lists the same ids as themeIds, in disjoint light and dark slots', () => {
        expect(Object.keys(THEMES).sort()).toEqual(
            [...LIGHT_THEME_IDS, ...DARK_THEME_IDS].sort()
        );
        const dark: readonly string[] = DARK_THEME_IDS;
        expect(LIGHT_THEME_IDS.filter((id) => dark.includes(id))).toEqual([]);
    });

    it.each([
        ...LIGHT_THEME_IDS.map((id) => [id, 'light'] as const),
        ...DARK_THEME_IDS.map((id) => [id, 'dark'] as const),
    ])("%s's mode matches its slot (%s)", (id, mode) => {
        expect(THEMES[id].tokens.mode).toBe(mode);
    });

    it.each(DEFINITIONS)(
        '$id has unique accents including its default',
        (def) => {
            const ids = def.accents.map((a) => a.id);
            expect(new Set(ids).size).toBe(ids.length);
            expect(ids).toContain(def.defaultAccent);
        }
    );

    it.each(DEFINITIONS)('$id has a name and every accent a label', (def) => {
        expect(def.name ?? def.nameKey).toBeTruthy();
        for (const accent of def.accents) {
            expect(accent.label ?? accent.labelKey).toBeTruthy();
        }
    });

    it('labels every family', () => {
        for (const family of THEME_FAMILIES) {
            const label = THEME_FAMILY_LABELS[family];
            expect(label.name ?? label.nameKey, family).toBeTruthy();
        }
    });

    it('uses every family, and lists every family a theme uses', () => {
        const used = new Set(DEFINITIONS.map((def) => def.family));
        expect([...used].sort()).toEqual([...THEME_FAMILIES].sort());
    });

    it.each(DEFINITIONS)('$id sets cards apart from the page', (def) => {
        const { bg, paper, cardBorder } = def.tokens;
        if (bg === paper) {
            expect(ratio(cardBorder, paper, paper)).toBeGreaterThanOrEqual(1.5);
        }
    });

    it('palettes hold only six-digit hex', () => {
        const palettes = Object.values(paletteModules).flatMap((mod) =>
            Object.entries(mod)
                .filter(([name]) => name.endsWith('_PALETTE'))
                .map(([, value]) => value)
        );
        expect(palettes).toHaveLength(8);
        for (const value of palettes.flatMap(leaves)) {
            expect(value).toMatch(/^#[0-9a-f]{6}$/i);
        }
    });

    it('palette files cite a source and licence, and NOTICE credits each source', () => {
        expect(paletteSources).toHaveLength(8);
        for (const [path, source] of paletteSources) {
            const urls = [...source.matchAll(/Source: (\S+)/g)].map(
                (m) => m[1]
            );
            expect(urls.length, path).toBeGreaterThan(0);
            expect(source, path).toMatch(/License: \S/);
            for (const url of urls) {
                expect(notice, `${path} ${url}`).toContain(url);
            }
        }
    });

    it('falls back to Quizaroni Light for an unknown id', () => {
        expect(getThemeDefinition('nope').id).toBe('quizaroni-light');
    });
});
