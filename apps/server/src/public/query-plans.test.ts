import type { Database, SQLQueryBindings } from 'bun:sqlite';
import { afterEach, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import * as schema from '../db/schema';
import { featuredCount } from '../moderation/moderation';
import { findProfile } from '../profiles/access';
import { featuredSummaries, loadIndex, sitemapSets } from './explore';

const LISTED_INDEX = 'USING INDEX studyset_listed_idx';
const TEMP_SORT = 'USE TEMP B-TREE';

let opened: Database | undefined;

afterEach(() => {
    if (opened) closeDatabase(opened);
    opened = undefined;
});

// The plan of each query `run` sends. Params must be bound: an unbound one is
// NULL, which can't match the partial index. No rows are needed, since without
// ANALYZE statistics the plan doesn't depend on the data.
function plansOf(run: (db: Db) => unknown): string[][] {
    const { sqlite } = openMemoryDatabase();
    opened = sqlite;
    const captured: { query: string; params: unknown[] }[] = [];
    const db = drizzle({
        client: sqlite,
        schema,
        logger: {
            logQuery: (query, params) => captured.push({ query, params }),
        },
    });
    run(db);
    return captured.map(({ query, params }) =>
        sqlite
            .query<{ detail: string }, SQLQueryBindings[]>(
                `EXPLAIN QUERY PLAN ${query}`
            )
            .all(...(params as SQLQueryBindings[]))
            .map((step) => step.detail)
    );
}

test.each([
    ['Explore', (db: Db) => loadIndex(db)],
    ['the sitemap', (db: Db) => sitemapSets(db, 10)],
])('%s reads only listed sets, already in order', (_name, run) => {
    expect(plansOf(run)).toEqual([[expect.stringContaining(LISTED_INDEX)]]);
});

test("a person's sets are found by their owner or in order, never by a full scan", () => {
    const plans = plansOf((db) =>
        loadIndex(db, { ownerId: 'ada', except: ['a'] })
    );
    expect(plans).toHaveLength(1);
    expect(plans[0]![0]).toMatch(
        /USING INDEX studyset_(owner_created|listed)_idx/
    );
});

test('a profile is found by its username, without a scan', () => {
    const plans = plansOf((db) => findProfile(db, 'teachers', 'ada'));
    expect(plans).toHaveLength(1);
    expect(plans[0]!.join('\n')).not.toMatch(/^SCAN /m);
});

test('Featured reads only listed sets, then sorts them', () => {
    expect(plansOf((db) => featuredSummaries(db, 10))).toEqual([
        [
            expect.stringContaining(LISTED_INDEX),
            expect.stringContaining(TEMP_SORT),
        ],
    ]);
});

test('the featured count reads only listed sets', () => {
    expect(plansOf((db) => featuredCount(db))).toEqual([
        [expect.stringContaining(LISTED_INDEX)],
    ]);
});
