import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    closeDatabase,
    DEFAULT_MIGRATIONS_FOLDER,
    openDatabase,
} from './index';
import { type Migration, readMigrationsFolder } from './migrations';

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

type Column = { name: string; type: string; pk: number };
type ForeignKey = { from: string; to: string | null; table: string };

const columnsOf = (sqlite: Database, table: string) =>
    sqlite
        .query<Column, []>(`PRAGMA table_info(${quote(table)})`)
        .all();

// One row in every table. Each column gets its own value, so data that ends up
// in the wrong column shows, and each foreign key gets its parent's value.
function fillEveryTable(sqlite: Database): void {
    let nextNumber = 1;
    const values = new Map<string, string | number>();
    const valueOf = (table: string, column: Column): string | number => {
        const key = `${table}.${column.name}`;
        const known = values.get(key);
        if (known !== undefined) return known;
        const link = sqlite
            .query<ForeignKey, []>(`PRAGMA foreign_key_list(${quote(table)})`)
            .all()
            .find((fk) => fk.from === column.name);
        const target =
            link &&
            columnsOf(sqlite, link.table).find((c) =>
                link.to === null ? c.pk === 1 : c.name === link.to
            );
        const value =
            link && target
                ? valueOf(link.table, target)
                : /INT|NUM|REAL/i.test(column.type)
                  ? nextNumber++
                  : key;
        values.set(key, value);
        return value;
    };

    sqlite.run('PRAGMA foreign_keys = OFF');
    for (const table of tableNames(sqlite)) {
        const columns = columnsOf(sqlite, table);
        const names = columns.map((c) => quote(c.name)).join(', ');
        const marks = columns.map(() => '?').join(', ');
        sqlite
            .query(`INSERT INTO ${quote(table)} (${names}) VALUES (${marks})`)
            .run(...columns.map((c) => valueOf(table, c)));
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

function withDataDir<T>(use: (dataDir: string) => T): T {
    const dataDir = mkdtempSync(join(tmpdir(), 'qz-upgrade-'));
    try {
        return use(dataDir);
    } finally {
        rmSync(dataDir, { recursive: true, force: true });
    }
}

function withDatabase<T>(
    dataDir: string,
    migrations: readonly Migration[],
    use: (sqlite: Database) => T
): T {
    const { sqlite } = openDatabase(dataDir, migrations);
    try {
        return use(sqlite);
    } finally {
        closeDatabase(sqlite);
    }
}

const createTableSql = (table: string): string =>
    withDataDir((dataDir) =>
        withDatabase(
            dataDir,
            ALL,
            (sqlite) =>
                sqlite
                    .query<{ sql: string }, [string]>(
                        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?"
                    )
                    .get(table)!.sql
        )
    );

const upgradeWithData = (
    from: readonly Migration[],
    to: readonly Migration[]
) =>
    withDataDir((dataDir) => {
        const before = withDatabase(dataDir, from, (sqlite) => {
            fillEveryTable(sqlite);
            expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
            return snapshot(sqlite);
        });
        return withDatabase(dataDir, to, (sqlite) => ({
            losses: findLosses(before, snapshot(sqlite)),
            brokenLinks: sqlite.query('PRAGMA foreign_key_check').all(),
            integrity: sqlite.query('PRAGMA integrity_check').all(),
        }));
    });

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
            'classroom_activity.studyset_uuid: studyset.studyset_uuid became null'
        );
    });

    test('catches values that swap columns', () => {
        const swap: Migration = {
            tag: 'swap',
            when: ALL.at(-1)!.when + 1,
            breakpoints: true,
            sql: 'UPDATE studyset SET title = description, description = title;',
        };
        const { losses } = upgradeWithData(ALL, [...ALL, swap]);
        expect(losses).toEqual([
            'studyset.title: studyset.title became studyset.description',
            'studyset.description: studyset.description became studyset.title',
        ]);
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
