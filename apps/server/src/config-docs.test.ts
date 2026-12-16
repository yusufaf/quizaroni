import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { USAGE } from './config';

// The docs site's configuration reference lists every setting by its QZ_*
// name. USAGE is the server's own list, so a setting added there without a
// docs entry fails here, in the same PR.
const CONFIG_PAGE = resolve(
    import.meta.dir,
    '../../../docs/src/content/docs/self-host/configuration.md'
);

describe('configuration docs', () => {
    test('document every QZ_* setting the server reads', () => {
        const page = readFileSync(CONFIG_PAGE, 'utf8');
        // "QZ_*" in USAGE's prose doesn't match: [A-Z_]+ needs a letter after QZ_.
        const names = [...new Set(USAGE.match(/QZ_[A-Z_]+/g))];

        // Guards against the regex silently matching nothing.
        expect(names.length).toBeGreaterThan(20);
        // Each needs its own entry, not just a mention in another's.
        const missing = names.filter(
            (name) => !page.includes(`### \`${name}\``)
        );
        expect(missing).toEqual([]);
    });
});
