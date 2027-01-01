import { describe, expect, it } from 'vite-plus/test';

const sources = import.meta.glob<string>(
    [
        '/src/views/Footer/**/*.{ts,tsx}',
        '/src/views/Landing/**/*.{ts,tsx}',
        '/src/views/NavBar/**/*.{ts,tsx}',
        '/src/views/ViewStudySet/**/*.{ts,tsx}',
    ],
    { query: '?raw', import: 'default', eager: true }
);

// Effects that make a page look like every generated one. Screens join the
// list above as they are redesigned.
const RULES: [string, RegExp][] = [
    ['gradient text', /background-?clip['"]?\s*:\s*['"]?text/i],
    ['blur', /(?<!\.)\bblur\(/],
    ['entrance on scroll', /\bwhileInView\b/],
    ['growing on hover', /\bwhileHover\b/],
    ['all caps', /text-?transform['"]?\s*:\s*['"]?uppercase/i],
    ['moving on hover', /:hover[^{]*\{[^}]*\btransform\s*:/],
    ['sparkle icon', /\bAutoAwesome\b/],
];

const broken = (source: string) =>
    RULES.filter(([, rule]) => rule.test(source)).map(([name]) => name);

describe('design rules', () => {
    it.each([
        ['gradient text', "WebkitBackgroundClip: 'text'"],
        ['blur', "filter: 'blur(40px)'"],
        ['entrance on scroll', '<motion.div whileInView={{ opacity: 1 }}>'],
        ['growing on hover', 'whileHover={{ scale: 1.05 }}'],
        ['all caps', "textTransform: 'uppercase'"],
        ['moving on hover', "'&:hover': {\n  transform: 'translateY(-1px)' }"],
        ['sparkle icon', "import { AutoAwesome } from '@mui/icons-material'"],
    ])('catches %s', (name, source) => {
        expect(broken(source)).toEqual([name]);
    });

    it('allows taking focus from a field', () => {
        expect(broken('field.blur()')).toEqual([]);
        expect(broken('field?.blur()')).toEqual([]);
    });

    it('covers the redesigned screens', () => {
        expect(Object.keys(sources)).toContain(
            '/src/views/ViewStudySet/ViewStudySet.tsx'
        );
        expect(Object.keys(sources)).toContain(
            '/src/views/NavBar/NavStyles.tsx'
        );
        expect(Object.keys(sources)).toContain(
            '/src/views/Landing/sections/Hero.tsx'
        );
    });

    // Filtered here, since a negated glob didn't leave the tests out.
    it.each(
        Object.entries(sources).filter(([path]) => !path.includes('.test.'))
    )('%s follows them', (_path, source) => {
        expect(broken(source)).toEqual([]);
    });

    it('leaves the set page flat', () => {
        expect(sources['/src/views/ViewStudySet/styles.tsx']).not.toContain(
            'boxShadow'
        );
    });
});
