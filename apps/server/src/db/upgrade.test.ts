import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { closeDatabase, DEFAULT_MIGRATIONS_FOLDER } from './index';
import {
    applyMigrations,
    type Migration,
    readMigrationsFolder,
} from './migrations';
import * as schema from './schema';

type Row = Record<string, unknown>;
/** Every table's rows, in the order they were inserted. */
type Snapshot = Record<string, Row[]>;

const ALL = readMigrationsFolder(DEFAULT_MIGRATIONS_FOLDER);
const quote = (name: string) => `"${name}"`;

function tableNames(sqlite: Database): string[] {
    return sqlite
        .query<{ name: string }, []>(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations'"
        )
        .all()
        .map((row) => row.name);
}

// One row in every table. Every text column holds 'x' and every number 1, so
// each foreign key points at the one row in its parent table.
function fillEveryTable(sqlite: Database): void {
    sqlite.run('PRAGMA foreign_keys = OFF');
    for (const table of tableNames(sqlite)) {
        const columns = sqlite
            .query<{ name: string; type: string }, []>(
                `PRAGMA table_info(${quote(table)})`
            )
            .all();
        const names = columns.map((c) => quote(c.name)).join(', ');
        const values = columns.map((c) =>
            /INT|NUM|REAL/i.test(c.type) ? 1 : 'x'
        );
        sqlite
            .query(
                `INSERT INTO ${quote(table)} (${names}) VALUES (${values.map(() => '?').join(', ')})`
            )
            .run(...values);
    }
    sqlite.run('PRAGMA foreign_keys = ON');
}

function snapshot(sqlite: Database): Snapshot {
    return Object.fromEntries(
        tableNames(sqlite).map((table) => [
            table,
            sqlite
                .query<Row, []>(`SELECT * FROM ${quote(table)} ORDER BY rowid`)
                .all(),
        ])
    );
}

// What an upgrade lost, one line each. New tables and columns are fine. A
// migration that removes or rewrites data on purpose needs an exception here.
function findLosses(before: Snapshot, after: Snapshot): string[] {
    return Object.entries(before).flatMap(([table, rows]) => {
        const upgraded = after[table];
        if (!upgraded) return [`${table}: table is gone`];
        return rows.flatMap((row, i) => {
            const now = upgraded[i];
            if (!now) return [`${table}: row is gone`];
            return Object.entries(row)
                .filter(([column, value]) => now[column] !== value)
                .map(([column, value]) =>
                    column in now
                        ? `${table}.${column}: ${String(value)} became ${String(now[column])}`
                        : `${table}.${column}: column is gone`
                );
        });
    });
}

function createTableSql(table: string): string {
    const sqlite = new Database(':memory:', { strict: true });
    try {
        applyMigrations(drizzle({ client: sqlite, schema }), ALL);
        return sqlite
            .query<{ sql: string }, [string]>(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?"
            )
            .get(table)!.sql;
    } finally {
        closeDatabase(sqlite);
    }
}

function upgradeWithData(from: readonly Migration[], to: readonly Migration[]) {
    const sqlite = new Database(':memory:', { strict: true });
    try {
        sqlite.run('PRAGMA foreign_keys = ON');
        const db = drizzle({ client: sqlite, schema });
        applyMigrations(db, from);
        fillEveryTable(sqlite);
        expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
        const before = snapshot(sqlite);
        applyMigrations(db, to);
        return {
            losses: findLosses(before, snapshot(sqlite)),
            brokenLinks: sqlite.query('PRAGMA foreign_key_check').all(),
            integrity: sqlite.query('PRAGMA integrity_check').all(),
        };
    } finally {
        closeDatabase(sqlite);
    }
}

describe('upgrading a database that holds data', () => {
    test.each(ALL.slice(0, -1).map((m, i) => [m.tag, i + 1] as const))(
        'keeps everything from %s',
        (_tag, count) => {
            expect(upgradeWithData(ALL.slice(0, count), ALL)).toEqual({
                losses: [],
                brokenLinks: [],
                integrity: [{ integrity_check: 'ok' }],
            });
        }
    );

    // Migrations run in a transaction, where SQLite ignores foreign_keys=OFF,
    // so dropping the old table deletes or unlinks every row that points at it.
    test('catches a table rebuild that wipes linked rows', () => {
        const rebuild: Migration = {
            tag: 'rebuild',
            when: ALL.at(-1)!.when + 1,
            breakpoints: true,
            sql: [
                'PRAGMA foreign_keys=OFF;',
                createTableSql('studyset').replace('studyset', 'new_studyset'),
                'INSERT INTO new_studyset SELECT * FROM studyset;',
                'DROP TABLE studyset;',
                'ALTER TABLE new_studyset RENAME TO studyset;',
            ].join('--> statement-breakpoint\n'),
        };
        const { losses, brokenLinks } = upgradeWithData(ALL, [...ALL, rebuild]);
        expect(brokenLinks).toEqual([]);
        expect(losses).toContain('study_session: row is gone');
        expect(losses).toContain(
            'classroom_activity.studyset_uuid: x became null'
        );
    });

    test('catches a dropped table and a dropped column', () => {
        const drop: Migration = {
            tag: 'drop',
            when: ALL.at(-1)!.when + 1,
            breakpoints: true,
            sql: [
                'DROP TABLE study_attempt;',
                'ALTER TABLE studyset DROP COLUMN description;',
            ].join('--> statement-breakpoint\n'),
        };
        const { losses } = upgradeWithData(ALL, [...ALL, drop]);
        expect(losses).toEqual(
            expect.arrayContaining([
                'study_attempt: table is gone',
                'studyset.description: column is gone',
            ])
        );
    });
});
