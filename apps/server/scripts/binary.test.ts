// End-to-end test of a built standalone binary, run alone in a fresh folder:
//   QZ_BINARY=dist/quizaroni-windows-x64.exe bun test scripts/binary.test.ts
// Imports nothing from node_modules, so the same file can run against any target.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
    readJournal,
    readMigrationsFolder,
    toMigrationMeta,
} from '../src/db/migrations';
import { appDataDir, PORTABLE_DATA_DIRNAME } from '../src/launcher';
import { photoJpeg, secret } from '../src/testing/images';

const BINARY = process.env.QZ_BINARY
    ? resolve(process.cwd(), process.env.QZ_BINARY)
    : '';
const MIGRATIONS = resolve(import.meta.dir, '../drizzle');
const LISTENING = /listening on (http:\/\/\S+) \(public URL (\S+)\)/;
// Printed after the listening line, sometimes in a later chunk.
const DATA_DIRECTORY = /Data directory: .*\r?\n/;
const QZ_VARS = [
    'QZ_PORT',
    'QZ_DATA_DIR',
    'QZ_HOST',
    'QZ_PUBLIC_URL',
    'QZ_WEB_DIR',
    'QZ_ADMIN_EMAIL',
    'QZ_ADMIN_PASSWORD',
    'QZ_REGISTRATION_MODE',
    'QZ_TEACHER_POLICY',
    'QZ_TRUST_PROXY',
    'QZ_INSECURE_COOKIES',
    'QZ_AI_CHAT',
    'QZ_PUBLISH',
    'QZ_PROFILES',
    'QZ_CLASSES',
    'QZ_STREAM',
    'QZ_OPEN_BROWSER',
    'QZ_SMTP_HOST',
    'QZ_SMTP_PORT',
    'QZ_SMTP_SECURITY',
    'QZ_SMTP_USER',
    'QZ_SMTP_PASSWORD',
    'QZ_SMTP_FROM',
];

let tmp: string;
let binDir: string;
let binary: string;
let cwd: string;
let home: string;
let env: Record<string, string | undefined>;

function migrationRows(dbFile: string): number {
    const db = new Database(dbFile, { readonly: true });
    try {
        return (
            db
                .query('SELECT count(*) AS n FROM __drizzle_migrations')
                .get() as {
                n: number;
            }
        ).n;
    } finally {
        db.close();
    }
}

function hasTable(dbFile: string, name: string): boolean {
    const db = new Database(dbFile, { readonly: true });
    try {
        return (
            db
                .query(
                    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
                )
                .get(name) !== null
        );
    } finally {
        db.close();
    }
}

// What drizzle's migrator writes, so the binary sees a DB an older release made.
function seedOldDb(dbFile: string, count: number): void {
    const db = new Database(dbFile, { create: true });
    try {
        db.run(
            'CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)'
        );
        const migrations = readMigrationsFolder(MIGRATIONS).slice(0, count);
        for (const meta of toMigrationMeta(migrations)) {
            for (const statement of meta.sql) {
                if (statement.trim()) db.run(statement);
            }
            db.run(
                'INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES (?, ?)',
                [meta.hash, meta.folderMillis]
            );
        }
    } finally {
        db.close();
    }
}

function run(args: string[], extraEnv: Record<string, string> = {}) {
    const proc = Bun.spawn([binary, '--port', '0', ...args], {
        cwd,
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...env, ...extraEnv },
    });
    const decoder = new TextDecoder();
    let output = '';
    const read = async (stream: ReadableStream<Uint8Array>) => {
        for await (const chunk of stream) {
            output += decoder.decode(chunk, { stream: true });
        }
    };
    const done = Promise.all([read(proc.stdout), read(proc.stderr)]);
    return {
        output: () => output,
        async waitFor(pattern: RegExp, ms = 20_000) {
            const deadline = Date.now() + ms;
            for (;;) {
                const match = output.match(pattern);
                if (match) return match;
                if (Date.now() > deadline || proc.exitCode !== null) {
                    throw new Error(
                        `no output matching ${pattern} within ${ms} ms:\n${output}`
                    );
                }
                await Bun.sleep(25);
            }
        },
        async stop() {
            proc.kill();
            await proc.exited;
            await done;
            return output;
        },
    };
}

// Windows can keep a stopped program's files locked for a moment, and Bun
// ignores rmSync's maxRetries.
async function removeDir(dir: string) {
    const deadline = Date.now() + 10_000;
    for (;;) {
        try {
            rmSync(dir, { recursive: true, force: true });
            return;
        } catch (error) {
            if (Date.now() > deadline) throw error;
            await Bun.sleep(100);
        }
    }
}

describe.skipIf(!BINARY)('standalone binary', () => {
    beforeAll(() => {
        // The binary reports its real path, so expand 8.3 short names and symlinks.
        tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'qz-binary-')));
        binDir = join(tmp, 'bin dir with spaces');
        cwd = join(tmp, 'cwd');
        home = join(tmp, 'app data');
        mkdirSync(binDir);
        mkdirSync(cwd);
        mkdirSync(home);
        binary = join(binDir, basename(BINARY));
        copyFileSync(BINARY, binary);
        env = { ...process.env };
        delete env.BUN_BE_BUN;
        for (const name of QZ_VARS) env[name] = '';
        Object.assign(env, {
            HOME: home,
            USERPROFILE: home,
            LOCALAPPDATA: join(home, 'AppData', 'Local'),
            XDG_DATA_HOME: join(home, '.local', 'share'),
            SSH_CONNECTION: '',
            SSH_TTY: '',
        });
    });

    afterAll(() => removeDir(tmp), 20_000);

    test('starts alone, uses the app-data dir and serves the app', async () => {
        const dataDir = appDataDir(process.platform, env, home);
        const server = run(['--open-browser', 'false'], {
            QZ_ADMIN_EMAIL: 'admin@example.com',
            QZ_ADMIN_PASSWORD: 'correct-horse-1',
        });
        try {
            const [, url] = await server.waitFor(LISTENING);
            await server.waitFor(DATA_DIRECTORY);
            expect(server.output()).toContain(`Data directory: ${dataDir}`);

            const health = await fetch(`${url}/api/health`);
            expect(health.status).toBe(200);
            expect(((await health.json()) as { status: string }).status).toBe(
                'ok'
            );

            const page = await fetch(`${url}/`);
            expect(page.status).toBe(200);
            expect(page.headers.get('content-type')).toContain('text/html');
            const script = (await page.text()).match(
                /src="(\/assets\/[^"]+\.js)"/
            )?.[1];
            expect(script).toBeDefined();
            const asset = await fetch(`${url}${script}`);
            expect(asset.status).toBe(200);
            expect(asset.headers.get('content-type')).toContain('javascript');
            expect(asset.headers.get('cache-control')).toContain('immutable');

            expect((await fetch(`${url}/manifest.json`)).status).toBe(200);
        } finally {
            await server.stop();
        }
        expect(migrationRows(join(dataDir, 'quizaroni.db'))).toBe(
            readJournal(MIGRATIONS).length
        );
        expect(readdirSync(binDir)).toEqual([basename(binary)]);
        expect(readdirSync(cwd)).toEqual([]);
    }, 60_000);

    test('healthcheck subcommand reports the running server', async () => {
        const healthcheck = (port: string) =>
            Bun.spawn([binary, 'healthcheck', '--port', port], {
                cwd,
                env,
                stdout: 'ignore',
                stderr: 'ignore',
            }).exited;
        const server = run(['--open-browser', 'false']);
        let port: string;
        try {
            const [, url] = await server.waitFor(LISTENING);
            port = new URL(url ?? '').port;
            expect(await healthcheck(port)).toBe(0);
        } finally {
            await server.stop();
        }
        expect(await healthcheck(port)).toBe(1);
    }, 60_000);

    test('draws the avatar of a public profile', async () => {
        const email = 'admin@example.com';
        const password = 'correct-horse-1';
        const server = run(
            ['--open-browser', 'false', '--data-dir', join(tmp, 'avatar data')],
            {
                QZ_ADMIN_EMAIL: email,
                QZ_ADMIN_PASSWORD: password,
                QZ_PROFILES: 'everyone',
            }
        );
        try {
            const [, url, publicUrl] = await server.waitFor(LISTENING);
            let cookie = '';
            const post = async (path: string, body: unknown) => {
                const res = await fetch(`${url}${path}`, {
                    method: 'POST',
                    headers: {
                        Origin: publicUrl ?? '',
                        'Content-Type': 'application/json',
                        ...(cookie ? { Cookie: cookie } : {}),
                    },
                    body: JSON.stringify(body),
                });
                expect(res.status).toBe(200);
                return res;
            };
            const signIn = await post('/api/auth/sign-in/email', {
                email,
                password,
            });
            cookie = signIn.headers
                .getSetCookie()
                .map((c) => c.split(';')[0])
                .join('; ');
            await post('/api/users/update-username', { username: 'pasta' });
            await post('/api/public-profile/turn-on', {
                about: '',
                favoriteSubject: null,
                favoritePasta: null,
                pinnedSets: [],
            });
            const pictures = new Set<string>();
            for (const style of [
                'adventurer',
                'avataaars',
                'bottts',
                'lorelei',
                'thumbs',
            ]) {
                await post('/api/users/update-metadata', {
                    updates: {
                        avatar: {
                            type: 'dicebear',
                            value: 'data:,',
                            preset: `${style}-1`,
                        },
                    },
                });
                const picture = await fetch(
                    `${url}/api/public/profiles/pasta/avatar`
                );
                expect(picture.status).toBe(200);
                expect(picture.headers.get('content-type')).toContain(
                    'image/svg+xml'
                );
                pictures.add(await picture.text());
            }
            expect(pictures.size).toBe(5);
        } finally {
            await server.stop();
        }
    }, 60_000);

    test('moderation subcommands run alongside the server', async () => {
        const dataDir = join(tmp, 'moderation data');
        const email = 'admin@example.com';
        const password = 'correct-horse-1';
        const server = run(['--open-browser', 'false', '--data-dir', dataDir], {
            QZ_ADMIN_EMAIL: email,
            QZ_ADMIN_PASSWORD: password,
        });
        try {
            const [, url, publicUrl] = await server.waitFor(LISTENING);
            let cookie = '';
            const post = async (path: string, body: unknown) => {
                const res = await fetch(`${url}${path}`, {
                    method: 'POST',
                    headers: {
                        Origin: publicUrl ?? '',
                        'Content-Type': 'application/json',
                        ...(cookie ? { Cookie: cookie } : {}),
                    },
                    body: JSON.stringify(body),
                });
                expect(res.status).toBe(200);
                return res;
            };
            const signIn = await post('/api/auth/sign-in/email', {
                email,
                password,
            });
            cookie = signIn.headers
                .getSetCookie()
                .map((c) => c.split(';')[0])
                .join('; ');
            const created = (await (
                await post('/api/studysets/create-studyset', {})
            ).json()) as { studyset: { studysetUUID: string } };
            const id = created.studyset.studysetUUID;
            await post('/api/studysets/update-studyset', {
                studysetUUID: id,
                updates: {
                    title: 'Cells',
                    cards: Array.from({ length: 4 }, (_, i) => ({
                        cardUUID: `c${i}`,
                        term: `term ${i}`,
                        definition: `definition ${i}`,
                    })),
                },
            });
            await post('/api/studysets/publish-studyset', {
                studysetUUID: id,
                subject: 'science',
            });

            const moderate = (command: string) =>
                Bun.spawn([binary, command, id, '--data-dir', dataDir], {
                    cwd,
                    env,
                    stdout: 'ignore',
                    stderr: 'ignore',
                }).exited;
            const ids = async (query = '') =>
                (
                    (await (
                        await fetch(`${url}/api/public/explore${query}`)
                    ).json()) as { items: { studysetUUID: string }[] }
                ).items.map((i) => i.studysetUUID);

            expect(await moderate('feature')).toBe(0);
            expect(await ids('?featured=1')).toContain(id);
            expect(await moderate('unpublish')).toBe(0);
            expect(await ids()).not.toContain(id);
        } finally {
            await server.stop();
        }
    }, 60_000);

    test('import is refused while the server runs, and a dry run reports', async () => {
        // Inputs built inline: this file must not import from node_modules.
        const inputs = join(tmp, 'import inputs');
        const set = '0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f';
        mkdirSync(join(inputs, 's3'), { recursive: true });
        const hash = await Bun.password.hash('old-password-1', {
            algorithm: 'argon2i',
            memoryCost: 8192,
            timeCost: 8,
        });
        writeFileSync(
            join(inputs, 'logto.jsonl'),
            JSON.stringify({
                tenant_id: 'default',
                id: 'ann',
                primary_email: 'ann@example.com',
                password_encrypted: hash,
                password_encryption_method: 'Argon2i',
            }) + '\n'
        );
        const exportTable = (table: string, item: Record<string, unknown>) => {
            const dir = join(inputs, 'dynamo', 'AWSDynamoDB', table);
            mkdirSync(join(dir, 'data'), { recursive: true });
            writeFileSync(
                join(dir, 'data', 'part.json.gz'),
                gzipSync(JSON.stringify({ Item: item }) + '\n')
            );
            writeFileSync(
                join(dir, 'manifest-files.json'),
                JSON.stringify({ itemCount: 1, dataFileS3Key: 'x/data/part.json.gz' }) + '\n'
            );
            writeFileSync(
                join(dir, 'manifest-summary.json'),
                JSON.stringify({
                    tableArn: `arn:aws:dynamodb:us-west-2:0:table/${table}`,
                    itemCount: 1,
                    outputFormat: 'DYNAMODB_JSON',
                })
            );
        };
        exportTable('quizaroni-prod-users', {
            PK: { S: 'user#ann' },
            SK: { S: 'userData' },
        });
        exportTable('quizaroni-prod-main', {
            PK: { S: 'userUUID#ann' },
            SK: { S: `studyset#${set}` },
            studysetUUID: { S: set },
            title: { S: 'Cells' },
            createdAt: { S: '2026-01-01T00:00:00.000Z' },
        });
        const args = [
            'import',
            '--logto-users',
            join(inputs, 'logto.jsonl'),
            '--dynamodb',
            join(inputs, 'dynamo'),
            '--s3',
            join(inputs, 's3'),
        ];
        const importCli = async (extra: string[]) => {
            const proc = Bun.spawn([binary, ...args, ...extra], {
                cwd,
                env,
                stdout: 'pipe',
                stderr: 'pipe',
            });
            const [code, stdout, stderr] = await Promise.all([
                proc.exited,
                new Response(proc.stdout).text(),
                new Response(proc.stderr).text(),
            ]);
            return { code, stdout, stderr };
        };

        const dataDir = join(tmp, 'import data');
        const server = run(['--open-browser', 'false', '--data-dir', dataDir]);
        try {
            await server.waitFor(LISTENING);
            const refused = await importCli(['--data-dir', dataDir]);
            expect(refused.code).toBe(1);
            expect(refused.stderr).toContain('is running on');
        } finally {
            await server.stop();
        }

        const dry = await importCli(['--dry-run']);
        expect(dry.stderr).toBe('');
        expect(dry.code).toBe(0);
        expect(dry.stdout).toContain('imported_users: 1');
        expect(dry.stdout).toContain('1 users and 1 sets would be imported');
    }, 60_000);

    test('clean-photos can decode and clean a stored photo', async () => {
        const dataDir = join(tmp, 'photos data');
        const id = '11111111-1111-4111-8111-111111111111';
        const photo = join(dataDir, 'files', id, id);
        mkdirSync(join(dataDir, 'files', id), { recursive: true });
        writeFileSync(join(dataDir, 'quizaroni.db'), '');
        writeFileSync(photo, await photoJpeg());
        const proc = Bun.spawn(
            [
                binary,
                'clean-photos',
                '--i-have-a-backup',
                '--data-dir',
                dataDir,
            ],
            { cwd, env, stdout: 'pipe', stderr: 'pipe' }
        );
        const [code, stdout, stderr] = await Promise.all([
            proc.exited,
            new Response(proc.stdout).text(),
            new Response(proc.stderr).text(),
        ]);
        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(stdout).toContain('Cleaned 1 images');
        expect(readFileSync(photo).includes(secret)).toBe(false);
    }, 60_000);

    test('upgrades an existing DB', async () => {
        const dataDir = join(tmp, 'old db dir');
        mkdirSync(dataDir);
        const dbFile = join(dataDir, 'quizaroni.db');
        seedOldDb(dbFile, 3);
        expect(migrationRows(dbFile)).toBe(3);
        const server = run(['--open-browser', 'false', '--data-dir', dataDir]);
        try {
            await server.waitFor(LISTENING);
        } finally {
            await server.stop();
        }
        expect(migrationRows(dbFile)).toBe(readJournal(MIGRATIONS).length);
        expect(hasTable(dbFile, 'registration_invite')).toBe(true);
    }, 60_000);

    test('prefers a quizaroni-data folder next to the binary', async () => {
        const portable = join(binDir, PORTABLE_DATA_DIRNAME);
        mkdirSync(portable);
        try {
            const server = run(['--open-browser', 'false']);
            try {
                await server.waitFor(LISTENING);
                await server.waitFor(DATA_DIRECTORY);
                expect(server.output()).toContain(
                    `Data directory: ${portable}`
                );
            } finally {
                await server.stop();
            }
        } finally {
            await removeDir(portable);
        }
    }, 60_000);

    test.skipIf(process.platform === 'win32')(
        'tries to open a browser by default',
        async () => {
            const emptyPath = join(tmp, 'empty path dir');
            mkdirSync(emptyPath, { recursive: true });
            // No xdg-open or open on PATH, so the launch fails without opening anything.
            const server = run([], { DISPLAY: ':0', PATH: emptyPath });
            try {
                await server.waitFor(/Could not open a browser/);
            } finally {
                await server.stop();
            }
        },
        60_000
    );
    test('exits at once with code 1 when the given port is taken', async () => {
        const holder = createServer();
        await new Promise<void>((done) =>
            holder.listen(0, '127.0.0.1', () => done())
        );
        const { port } = holder.address() as { port: number };
        // stdin is ignored, not a TTY, so a startup error must never wait for Enter.
        const proc = Bun.spawn(
            [
                binary,
                '--port',
                String(port),
                '--data-dir',
                join(tmp, 'port-taken data'),
                '--open-browser',
                'false',
            ],
            { cwd, stdout: 'pipe', stderr: 'pipe', env }
        );
        try {
            const outcome = await Promise.race([
                proc.exited,
                Bun.sleep(15_000).then(() => 'timeout' as const),
            ]);
            expect(outcome).toBe(1);
            const output =
                (await new Response(proc.stdout).text()) +
                (await new Response(proc.stderr).text());
            expect(output).toContain(`Could not listen on 127.0.0.1:${port}`);
        } finally {
            proc.kill();
            await new Promise<void>((done) => holder.close(() => done()));
        }
    }, 30_000);
});
