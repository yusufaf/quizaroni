import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AiDeps, UpstreamFetch } from '../ai/routes';
import {
    DriveBackups,
    type DriveBackupsConfig,
} from '../drive-backup/backups';
import type { FeedbackDeps } from '../feedback/routes';
import type { ImageDeps } from '../images/routes';
import type { TextbookDeps } from '../textbooks/routes';
import type { ReportDeps } from '../reports/routes';
import { createApp } from '../app';
import type { ProfilesSetting } from '../config';
import type { JoinLimits } from '../classes/routes';
import { type AccountLimits, NO_LIMITS } from '../studysets/quota';
import { StreamHub } from '../classes/stream-hub';
import { diskWebAssets } from '../web-assets';
import { hashPassword } from '../auth/auth';
import { ipEnv, nextTestIp, testAuth } from '../auth/testing';
import { closeDatabase, type Db, openDatabase } from '../db';
import { FileStore } from '../files/store';
import { UploadRegistry } from '../files/uploads';
import { instanceSettings } from '../db/schema';
import { Mailer, type MailTransport } from '../mail/mailer';
import { SETTING } from '../settings';
import { completeSetup, SetupGate } from '../setup/setup';

// Test helpers only: a set-up instance with open registration, driven over
// app.request() with a same-origin JSON POST, as the web app sends.

export const ADMIN_EMAIL = 'admin@example.com';
export const ADMIN_PASSWORD = 'correct-horse-1';
export const PUBLIC_URL = 'http://localhost';

export type RouteHarness = {
    app: ReturnType<typeof createApp>;
    db: Db;
    files: FileStore;
    uploads: UploadRegistry;
    webDir: string;
    dataDir: string;
    mailer: Mailer;
    driveBackups: DriveBackups;
    streamHub: StreamHub;
    minAge: number;
    close(): void;
};

// Fails any test that reaches for a real AI provider.
export const refuseFetch: UpstreamFetch = () =>
    Promise.reject(new Error('unexpected upstream call'));

export async function createRouteHarness(
    o: {
        ai?: AiDeps;
        images?: ImageDeps;
        textbooks?: TextbookDeps;
        drive?: Pick<
            DriveBackupsConfig,
            'google' | 'fetch' | 'now' | 'maxBytes'
        >;
        feedback?: FeedbackDeps;
        reports?: ReportDeps;
        mailTransport?: MailTransport;
        limits?: Partial<AccountLimits>;
        publish?: boolean;
        profiles?: ProfilesSetting;
        minAge?: number;
        classes?: boolean;
        stream?: boolean;
        leaderboards?: boolean;
        streamHeartbeatMs?: number;
        classJoinLimits?: JoinLimits;
        classBulkStudentLimits?: { windowMs: number; max: number };
        publishLimit?: { windowMs: number; max: number };
    } = {}
): Promise<RouteHarness> {
    const root = mkdtempSync(join(tmpdir(), 'qz-routes-'));
    const webDir = join(root, 'web');
    mkdirSync(webDir, { recursive: true });
    writeFileSync(join(webDir, 'index.html'), '<!doctype html>');
    const dataDir = join(root, 'data');
    const opened = openDatabase(dataDir);
    completeSetup(opened.db, {
        name: 'Admin',
        email: ADMIN_EMAIL,
        passwordHash: await hashPassword(ADMIN_PASSWORD),
        registrationMode: 'open',
        teacherPolicy: 'admin_approved',
        publicUrl: undefined,
    });
    opened.db
        .insert(instanceSettings)
        .values({
            key: SETTING.registrationMode,
            value: 'open',
            updatedAt: new Date(),
        })
        .onConflictDoUpdate({
            target: instanceSettings.key,
            set: { value: 'open' },
        })
        .run();
    const files = new FileStore(dataDir);
    files.resetStaging();
    const uploads = new UploadRegistry(files);
    const mailer = new Mailer(opened.db, o.mailTransport);
    const driveBackups = new DriveBackups({
        db: opened.db,
        mailer,
        publicUrl: () => PUBLIC_URL,
        fetch: () => Promise.reject(new Error('unexpected upstream call')),
        ...o.drive,
    });
    const streamHub = new StreamHub();
    const app = createApp({
        sqlite: opened.sqlite,
        db: opened.db,
        files,
        uploads,
        limits: { ...NO_LIMITS, ...o.limits },
        web: diskWebAssets(webDir),
        version: '0.0.0-test',
        setup: new SetupGate(opened.db, undefined),
        auth: testAuth(opened.db, {
            publicUrl: PUBLIC_URL,
            mailer,
            files,
            minAge: o.minAge,
            onPasswordChanged: (userId) => driveBackups.suspend(userId),
            onAccountDeleted: (userId) => driveBackups.cancel(userId),
        }),
        trustProxy: false,
        mailer,
        ai: o.ai ?? { enabled: true, fetch: refuseFetch },
        images: o.images ?? { enabled: true, fetch: refuseFetch },
        textbooks: o.textbooks ?? { enabled: true, fetch: refuseFetch },
        driveBackups,
        feedback: o.feedback,
        reports: o.reports,
        publish: o.publish ?? true,
        profiles: o.profiles,
        classes: o.classes ?? false,
        stream: o.stream ?? false,
        leaderboards: o.leaderboards ?? false,
        streamHub,
        streamHeartbeatMs: o.streamHeartbeatMs,
        classJoinLimits: o.classJoinLimits,
        classBulkStudentLimits: o.classBulkStudentLimits,
        publishLimit: o.publishLimit,
    });
    return {
        app,
        db: opened.db,
        files,
        uploads,
        webDir,
        dataDir,
        mailer,
        driveBackups,
        streamHub,
        minAge: o.minAge ?? 0,
        close() {
            closeDatabase(opened.sqlite);
            rmSync(root, { recursive: true, force: true });
        },
    };
}

export type CallOptions = {
    body?: unknown;
    rawBody?: string;
    cookie?: string;
    headers?: Record<string, string>;
    env?: Record<string, unknown>;
};

export function apiRequest(
    h: RouteHarness,
    path: string,
    o: CallOptions = {}
): Promise<Response> {
    const headers: Record<string, string> = {
        Origin: PUBLIC_URL,
        'Content-Type': 'application/json',
        ...o.headers,
    };
    if (o.cookie) headers.Cookie = o.cookie;
    return Promise.resolve(
        h.app.request(
            `http://localhost${path}`,
            {
                method: 'POST',
                headers,
                body: o.rawBody ?? JSON.stringify(o.body ?? {}),
            },
            { ...ipEnv(nextTestIp()), ...o.env }
        )
    );
}

export function cookieFrom(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
}

// Answers the sign-up age question as an adult; returns the pass cookie.
export async function passAgeCheck(h: RouteHarness): Promise<string> {
    const res = await apiRequest(h, '/api/auth/age-check', {
        body: { year: new Date().getUTCFullYear() - 30, month: 1 },
    });
    if (res.status !== 200) {
        throw new Error(`age check failed with ${res.status}`);
    }
    return cookieFrom(res);
}

let signupCounter = 0;

export async function signUp(
    h: RouteHarness
): Promise<{ cookie: string; email: string; password: string }> {
    const email = `ada${++signupCounter}@example.com`;
    const password = 'ada-password-1';
    const res = await apiRequest(h, '/api/auth/sign-up/email', {
        body: { name: 'Ada', email, password },
        cookie: h.minAge > 0 ? await passAgeCheck(h) : undefined,
    });
    if (res.status !== 200) {
        throw new Error(`sign-up failed with ${res.status}`);
    }
    return { cookie: cookieFrom(res), email, password };
}

export async function signIn(
    h: RouteHarness,
    email: string,
    password: string
): Promise<string> {
    const res = await apiRequest(h, '/api/auth/sign-in/email', {
        body: { email, password },
    });
    if (res.status !== 200) {
        throw new Error(`sign-in failed with ${res.status}`);
    }
    return cookieFrom(res);
}

export function apiGet(
    h: RouteHarness,
    path: string,
    o: {
        cookie?: string;
        headers?: Record<string, string>;
        env?: Record<string, unknown>;
    } = {}
): Promise<Response> {
    const headers: Record<string, string> = { ...o.headers };
    if (o.cookie) headers.Cookie = o.cookie;
    return Promise.resolve(
        h.app.request(
            `http://localhost${path}`,
            { method: 'GET', headers },
            { ...ipEnv(nextTestIp()), ...o.env }
        )
    );
}

// A raw-bytes PUT, as the browser sends a part: same origin, no JSON.
export function apiPut(
    h: RouteHarness,
    path: string,
    bytes: Uint8Array,
    o: { cookie?: string; headers?: Record<string, string> } = {}
): Promise<Response> {
    const headers: Record<string, string> = {
        Origin: PUBLIC_URL,
        ...o.headers,
    };
    if (o.cookie) headers.Cookie = o.cookie;
    return Promise.resolve(
        h.app.request(
            `http://localhost${path}`,
            { method: 'PUT', headers, body: bytes },
            ipEnv(nextTestIp())
        )
    );
}
