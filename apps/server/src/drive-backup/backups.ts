import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import type { SocialProviderConfig } from '../auth/social-config';
import type { Db } from '../db';
import { sanitizeLogArg } from '../db/errors';
import { driveBackup, user } from '../db/schema';
import type { Mailer } from '../mail/mailer';
import type { StudysetView } from '../studysets/store';
import { isPlaceholderEmail } from '../users/placeholder-email';
import { buildUserDataExport } from '../users/profile';
import { DriveError, type DriveFetch, GoogleDrive } from './google';
import { connectedMessage, problemMessage } from './messages';
import { DAY_MS, nextAttempt, type Outcome } from './retry';
import { TokenBox } from './token-box';

export const CALLBACK_PATH = '/api/drive-backup/callback';
export const FOLDER_NAME = 'Quizaroni backups';
export const KEEP_FILES = 8;
// The import page's own limit (MAX_APKG_BYTES): a larger file can't be restored.
export const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
export const STALE_MS = 14 * DAY_MS;
const CHECK_EVERY_MS = 10 * 60 * 1000;
export const STATE_TTL_MS = 10 * 60 * 1000;

type Row = typeof driveBackup.$inferSelect;
export type Problem = 'reconnect' | 'drive_full' | 'too_large' | 'stale';
export type ConnectResult = 'connected' | 'expired' | 'permission' | 'failed';

export type BackupStatus = {
    connected: boolean;
    email: string | null;
    lastSuccessAt: string | null;
    nextAttemptAt: string | null;
    running: boolean;
    /** The last try failed and another is planned. */
    retrying: boolean;
    problem: Problem | null;
};

export type DriveBackupsConfig = {
    db: Db;
    mailer: Mailer;
    publicUrl: () => string;
    /** Omitted means the feature is off. */
    google?: SocialProviderConfig;
    fetch?: DriveFetch;
    now?: () => Date;
    maxBytes?: number;
};

type PendingConnect = { state: string; expires: number; used: boolean };

// Opening a set changes its lastViewed. That mustn't count as an edit, or
// weeks of only studying would push out the last good copy of a deleted set.
function hashOf(sets: StudysetView[]): string {
    const content = sets.map(
        ({ lastViewed: _v, updatedAt: _u, revision: _r, ...rest }) => rest
    );
    return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

const lastGood = (row: Row): number =>
    Math.max(row.lastSuccessAt?.getTime() ?? 0, row.createdAt.getTime());

export class DriveBackups {
    private readonly db: Db;
    private readonly now: () => Date;
    private readonly drive: GoogleDrive | undefined;
    private readonly box: TokenBox | undefined;
    private readonly pending = new Map<string, PendingConnect>();
    private readonly runs = new Map<string, AbortController>();
    // Accounts are backed up one at a time, so only one export is in memory.
    private queue: Promise<void> = Promise.resolve();
    private timer: ReturnType<typeof setInterval> | undefined;
    private stopped = false;

    constructor(private readonly cfg: DriveBackupsConfig) {
        this.db = cfg.db;
        this.now = cfg.now ?? (() => new Date());
        if (cfg.google) {
            this.drive = new GoogleDrive(cfg.google, cfg.fetch);
            this.box = new TokenBox(cfg.google.clientSecret);
        }
    }

    get enabled(): boolean {
        return this.drive !== undefined;
    }

    start(): void {
        if (!this.enabled || this.timer) return;
        this.runDue();
        this.timer = setInterval(() => this.runDue(), CHECK_EVERY_MS);
        this.timer.unref?.();
    }

    async stop(): Promise<void> {
        this.stopped = true;
        clearInterval(this.timer);
        for (const run of this.runs.values()) run.abort();
        await this.idle();
    }

    /** Resolves once no backup is running or waiting. */
    async idle(): Promise<void> {
        let last: Promise<void>;
        do {
            last = this.queue;
            await last;
        } while (last !== this.queue);
    }

    runDue(): void {
        try {
            const due = this.db
                .select({ userId: driveBackup.userId })
                .from(driveBackup)
                // A banned user can't disconnect, so theirs wait for the unban.
                .innerJoin(user, eq(user.id, driveBackup.userId))
                .where(
                    and(
                        isNull(user.bannedAt),
                        isNotNull(driveBackup.nextAttemptAt),
                        lte(driveBackup.nextAttemptAt, this.now())
                    )
                )
                .orderBy(asc(driveBackup.nextAttemptAt))
                .all();
            for (const { userId } of due) this.run(userId);
        } catch (err) {
            console.error(
                'Could not look for due Drive backups:',
                sanitizeLogArg(err)
            );
        }
    }

    /** Starts a backup, unless one is already running for this user. */
    run(userId: string): void {
        if (this.stopped || !this.enabled || this.runs.has(userId)) return;
        const controller = new AbortController();
        this.runs.set(userId, controller);
        this.queue = this.queue.then(async () => {
            try {
                if (!controller.signal.aborted) {
                    await this.backUp(userId, controller.signal);
                }
            } catch (err) {
                console.error('Drive backup crashed:', sanitizeLogArg(err));
            } finally {
                if (this.runs.get(userId) === controller) {
                    this.runs.delete(userId);
                }
            }
        });
    }

    status(userId: string): BackupStatus {
        const row = this.row(userId);
        return {
            connected: row !== undefined,
            email: row?.googleEmail ?? null,
            lastSuccessAt: row?.lastSuccessAt?.toISOString() ?? null,
            nextAttemptAt: row?.nextAttemptAt?.toISOString() ?? null,
            running: this.runs.has(userId),
            retrying: row?.status === 'retrying',
            problem: row ? this.problemOf(row) : null,
        };
    }

    /** The Google page to send the user to. */
    beginConnect(userId: string): string {
        const at = this.now().getTime();
        for (const [id, entry] of this.pending) {
            if (entry.expires <= at) this.pending.delete(id);
        }
        const state = randomBytes(32).toString('base64url');
        this.pending.set(userId, {
            state,
            expires: at + STATE_TTL_MS,
            used: false,
        });
        return this.drive!.consentUrl(state, this.redirectUri());
    }

    /** Uses up the state of a connect this user started. */
    claimState(userId: string, state: string | undefined): boolean {
        const entry = this.pending.get(userId);
        if (
            !entry ||
            entry.used ||
            entry.state !== state ||
            entry.expires <= this.now().getTime()
        ) {
            return false;
        }
        entry.used = true;
        return true;
    }

    /** Call only after claimState said yes. */
    async finishConnect(
        userId: string,
        code: string,
        signal: AbortSignal
    ): Promise<ConnectResult> {
        const entry = this.pending.get(userId);
        try {
            const tokens = await this.drive!.exchangeCode(
                code,
                this.redirectUri(),
                signal
            );
            const google = await this.drive!.account(
                tokens.accessToken,
                signal
            );
            // A password change or a newer connect came in between.
            if (!entry || this.pending.get(userId) !== entry) return 'expired';
            this.save(userId, google, tokens.refreshToken);
        } catch (err) {
            console.error(
                'Could not connect a Google Drive:',
                err instanceof DriveError ? err.message : sanitizeLogArg(err)
            );
            return err instanceof DriveError && err.kind === 'permission'
                ? 'permission'
                : 'failed';
        } finally {
            if (this.pending.get(userId) === entry) this.pending.delete(userId);
        }
        this.mail(userId, 'Drive backup notice', (to) =>
            connectedMessage({ to, publicUrl: this.cfg.publicUrl() })
        );
        this.run(userId);
        return 'connected';
    }

    // Google isn't told: revoking drops every scope of the project, which
    // would also undo Google sign-in and cut off another account here that
    // backs up to the same Drive.
    disconnect(userId: string): void {
        this.cancel(userId);
        this.db.delete(driveBackup).where(eq(driveBackup.userId, userId)).run();
    }

    // After a password change or reset. Whoever connected the Drive may be the
    // person the change is meant to lock out. The row stays, without its
    // token, so the user is told that backups stopped.
    suspend(userId: string): void {
        this.cancel(userId);
        const row = this.row(userId);
        if (!row) return;
        this.db
            .update(driveBackup)
            .set({
                connectionId: crypto.randomUUID(),
                refreshTokenEnc: null,
                status: 'reconnect',
                nextAttemptAt: null,
                ...(row.status !== 'reconnect' && { notifiedAt: null }),
            })
            .where(eq(driveBackup.userId, userId))
            .run();
        if (this.enabled) this.reportProblem(userId);
    }

    /** Stops a connect or a backup in progress, for a user who is leaving. */
    cancel(userId: string): void {
        this.pending.delete(userId);
        this.runs.get(userId)?.abort();
        this.runs.delete(userId);
    }

    private redirectUri(): string {
        return `${this.cfg.publicUrl()}${CALLBACK_PATH}`;
    }

    private row(userId: string): Row | undefined {
        return this.db
            .select()
            .from(driveBackup)
            .where(eq(driveBackup.userId, userId))
            .get();
    }

    private save(
        userId: string,
        google: { id: string; email: string | null },
        refreshToken: string
    ): void {
        this.runs.get(userId)?.abort();
        this.runs.delete(userId);
        const now = this.now();
        const connection = {
            connectionId: crypto.randomUUID(),
            googleAccountId: google.id,
            googleEmail: google.email,
            refreshTokenEnc: this.box!.seal(refreshToken, userId),
            status: 'ok' as const,
            failures: 0,
            notifiedAt: null,
            nextAttemptAt: now,
            createdAt: now,
        };
        const sameDrive = this.row(userId)?.googleAccountId === google.id;
        this.db
            .insert(driveBackup)
            .values({ userId, files: [], ...connection })
            .onConflictDoUpdate({
                target: driveBackup.userId,
                set: sameDrive
                    ? connection
                    : {
                          ...connection,
                          folderId: null,
                          files: [],
                          lastHash: null,
                          lastSuccessAt: null,
                      },
            })
            .run();
    }

    // Only while the connection is still the one the run started with.
    private update(row: Row, set: Partial<Row>): void {
        this.db
            .update(driveBackup)
            .set(set)
            .where(
                and(
                    eq(driveBackup.userId, row.userId),
                    eq(driveBackup.connectionId, row.connectionId)
                )
            )
            .run();
    }

    private async backUp(userId: string, signal: AbortSignal): Promise<void> {
        const row = this.row(userId);
        if (!row?.refreshTokenEnc) return;
        let outcome: Outcome;
        try {
            outcome = await this.upload(row, signal);
        } catch (err) {
            if (signal.aborted) return;
            outcome = 'failed';
            if (err instanceof DriveError) {
                console.error(`Drive backup failed (${err.message}).`);
                if (err.kind === 'bad_client') {
                    console.error(
                        'Google refused QZ_GOOGLE_CLIENT_ID and QZ_GOOGLE_CLIENT_SECRET; no Drive backup can run until they are right.'
                    );
                }
                if (err.kind === 'reconnect' || err.kind === 'drive_full') {
                    outcome = err.kind;
                }
            } else {
                console.error('Drive backup failed:', sanitizeLogArg(err));
            }
        }
        if (signal.aborted) return;
        const now = this.now();
        const failures = outcome === 'ok' ? 0 : row.failures + 1;
        this.update(row, {
            status: outcome === 'failed' ? 'retrying' : outcome,
            failures,
            nextAttemptAt: nextAttempt(outcome, failures, now),
            ...(outcome === 'ok' && { lastSuccessAt: now, notifiedAt: null }),
            ...(outcome === 'reconnect' && {
                refreshTokenEnc: null,
                notifiedAt: null,
            }),
        });
        if (outcome !== 'ok') this.reportProblem(userId);
    }

    private async upload(row: Row, signal: AbortSignal): Promise<Outcome> {
        const drive = this.drive!;
        const refreshToken = this.box!.open(row.refreshTokenEnc!, row.userId);
        if (refreshToken === null) {
            // Perhaps a mistyped secret: keep the token for a while, so that
            // putting the right one back is enough.
            if (this.isStale(row)) return 'reconnect';
            throw new DriveError(
                'failed',
                'token does not open; has QZ_GOOGLE_CLIENT_SECRET changed?'
            );
        }
        // Before anything else, even with nothing to upload: Google drops a
        // refresh token that goes unused for six months.
        const token = await drive.refresh(refreshToken, signal);

        const now = this.now();
        const exported = buildUserDataExport(this.db, row.userId, {
            includeStudysets: true,
            now,
        });
        // Only the sets: the profile changes with every study session.
        const hash = hashOf(exported.studysets ?? []);
        const newest = row.files[0];
        if (
            newest &&
            hash === row.lastHash &&
            (await drive.exists(token, newest.id, signal))
        ) {
            return 'ok';
        }

        const bytes = Buffer.from(JSON.stringify(exported));
        if (bytes.byteLength > (this.cfg.maxBytes ?? MAX_BACKUP_BYTES)) {
            return 'too_large';
        }

        let { folderId } = row;
        if (!folderId || !(await drive.exists(token, folderId, signal))) {
            folderId = await drive.createFolder(token, FOLDER_NAME, signal);
            this.update(row, { folderId });
        }

        const date = now.toISOString().slice(0, 10);
        const today = row.files.find((f) => f.date === date);
        const replace =
            today && (await drive.exists(token, today.id, signal))
                ? today.id
                : undefined;
        const id = await drive.upload(
            token,
            {
                fileId: replace,
                folderId,
                name: `quizaroni-data-${date}.json`,
                bytes,
            },
            signal
        );
        const files = [
            { id, date },
            ...row.files.filter((f) => f.date !== date),
        ];
        this.update(row, { files, lastHash: hash });
        await this.prune(row, token, files, signal);
        return 'ok';
    }

    // The new backup is safe by now, so a file that can't be deleted stays on
    // the list for the next run instead of failing this one.
    private async prune(
        row: Row,
        token: string,
        files: Row['files'],
        signal: AbortSignal
    ): Promise<void> {
        const left = files.slice(0, KEEP_FILES);
        const old = files.slice(KEEP_FILES);
        if (old.length === 0) return;
        for (const file of old) {
            try {
                await this.drive!.remove(token, file.id, signal);
            } catch {
                left.push(file);
            }
        }
        this.update(row, { files: left });
    }

    private problemOf(row: Row): Problem | null {
        if (
            row.status === 'reconnect' ||
            row.status === 'drive_full' ||
            row.status === 'too_large'
        ) {
            return row.status;
        }
        return this.isStale(row) ? 'stale' : null;
    }

    private isStale(row: Row): boolean {
        return this.now().getTime() - lastGood(row) > STALE_MS;
    }

    private reportProblem(userId: string): void {
        const row = this.row(userId);
        const problem = row && this.problemOf(row);
        if (!problem || row.notifiedAt) return;
        this.update(row, { notifiedAt: this.now() });
        this.mail(userId, 'Drive backup problem', (to) =>
            problemMessage({ to, problem, publicUrl: this.cfg.publicUrl() })
        );
    }

    private mail(
        userId: string,
        label: string,
        message: (to: string) => { to: string; subject: string; text: string }
    ): void {
        const to = this.db
            .select({ email: user.email })
            .from(user)
            .where(eq(user.id, userId))
            .get()?.email;
        // A teacher-created account has no address to send to.
        if (!to || isPlaceholderEmail(to)) return;
        this.cfg.mailer.notify({ ...message(to), label });
    }
}
