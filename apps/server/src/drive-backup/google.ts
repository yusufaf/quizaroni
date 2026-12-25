import { z } from 'zod';
import type { SocialProviderConfig } from '../auth/social-config';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_URL = 'https://www.googleapis.com/drive/v3';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';
const CALL_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

export type DriveFetch = (url: string, init: RequestInit) => Promise<Response>;

export type DriveErrorKind =
    | 'reconnect'
    | 'permission'
    | 'drive_full'
    | 'bad_client'
    | 'failed';

/** Its message holds only a step, a status and Google's reason code. */
export class DriveError extends Error {
    constructor(
        readonly kind: DriveErrorKind,
        message: string
    ) {
        super(message);
        this.name = 'DriveError';
    }
}

const TokenReply = z.object({
    access_token: z.string().min(1),
    refresh_token: z.string().min(1).optional(),
    scope: z.string().optional(),
});
const AboutReply = z.object({
    user: z.object({
        permissionId: z.string().min(1),
        emailAddress: z.string().min(1).optional(),
    }),
});
const FileReply = z.object({ id: z.string().min(1) });
const FileState = z.object({ trashed: z.boolean().optional() });

const KINDS: Record<string, DriveErrorKind> = {
    invalid_grant: 'reconnect',
    invalid_client: 'bad_client',
    storageQuotaExceeded: 'drive_full',
};

// Token errors are { error: 'code' }; API errors nest a list of reasons.
async function reasonOf(res: Response): Promise<string> {
    let reason: unknown;
    try {
        const { error } = (await res.json()) as {
            error?: string | { errors?: { reason?: unknown }[] };
        };
        reason = typeof error === 'string' ? error : error?.errors?.[0]?.reason;
    } catch {}
    return typeof reason === 'string' && /^\w{1,60}$/.test(reason)
        ? reason
        : 'unknown';
}

export type DriveAccount = { id: string; email: string | null };

export class GoogleDrive {
    constructor(
        private readonly client: SocialProviderConfig,
        private readonly fetch: DriveFetch = (url, init) =>
            globalThis.fetch(url, init)
    ) {}

    consentUrl(state: string, redirectUri: string): string {
        const params = new URLSearchParams({
            client_id: this.client.clientId,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: DRIVE_SCOPE,
            access_type: 'offline',
            // Without it, Google sends no refresh token the second time.
            prompt: 'consent',
            state,
        });
        return `${AUTH_URL}?${params}`;
    }

    async exchangeCode(
        code: string,
        redirectUri: string,
        signal: AbortSignal
    ): Promise<{ accessToken: string; refreshToken: string }> {
        const reply = await this.token(
            {
                grant_type: 'authorization_code',
                code,
                redirect_uri: redirectUri,
            },
            signal
        );
        if (!reply.scope?.split(' ').includes(DRIVE_SCOPE)) {
            throw new DriveError('permission', 'connect: scope not granted');
        }
        if (!reply.refresh_token) {
            throw new DriveError('failed', 'connect: no refresh token');
        }
        return {
            accessToken: reply.access_token,
            refreshToken: reply.refresh_token,
        };
    }

    async refresh(refreshToken: string, signal: AbortSignal): Promise<string> {
        const reply = await this.token(
            { grant_type: 'refresh_token', refresh_token: refreshToken },
            signal
        );
        return reply.access_token;
    }

    async account(token: string, signal: AbortSignal): Promise<DriveAccount> {
        const res = await this.call(
            'account',
            `${API_URL}/about?fields=user(permissionId,emailAddress)`,
            { token, signal }
        );
        const { user } = await this.parse('account', AboutReply, res);
        return { id: user.permissionId, email: user.emailAddress ?? null };
    }

    /** False for a file that is gone or in the trash. */
    async exists(
        token: string,
        id: string,
        signal: AbortSignal
    ): Promise<boolean> {
        const res = await this.call(
            'check',
            `${API_URL}/files/${encodeURIComponent(id)}?fields=trashed`,
            { token, signal, allow404: true }
        );
        if (res.status === 404) return false;
        return !(await this.parse('check', FileState, res)).trashed;
    }

    async createFolder(
        token: string,
        name: string,
        signal: AbortSignal
    ): Promise<string> {
        const res = await this.call('folder', `${API_URL}/files?fields=id`, {
            token,
            signal,
            method: 'POST',
            json: { name, mimeType: FOLDER_TYPE },
        });
        return (await this.parse('folder', FileReply, res)).id;
    }

    /** Creates a file in the folder, or replaces the bytes of `fileId`. */
    async upload(
        token: string,
        o: { fileId?: string; folderId: string; name: string; bytes: Buffer },
        signal: AbortSignal
    ): Promise<string> {
        const target = o.fileId ? `/${encodeURIComponent(o.fileId)}` : '';
        const start = await this.call(
            'upload start',
            `${UPLOAD_URL}${target}?uploadType=resumable&fields=id`,
            {
                token,
                signal,
                method: o.fileId ? 'PATCH' : 'POST',
                json: o.fileId
                    ? { name: o.name }
                    : { name: o.name, parents: [o.folderId] },
                headers: {
                    'X-Upload-Content-Type': 'application/json',
                    'X-Upload-Content-Length': String(o.bytes.byteLength),
                },
            }
        );
        const res = await this.call(
            'upload',
            uploadSession(start.headers.get('location')),
            {
                token,
                signal,
                method: 'PUT',
                body: o.bytes,
                headers: { 'Content-Type': 'application/json' },
                timeoutMs: UPLOAD_TIMEOUT_MS,
            }
        );
        return (await this.parse('upload', FileReply, res)).id;
    }

    async remove(token: string, id: string, signal: AbortSignal) {
        await this.call(
            'remove',
            `${API_URL}/files/${encodeURIComponent(id)}`,
            { token, signal, method: 'DELETE', allow404: true }
        );
    }

    private async token(
        params: Record<string, string>,
        signal: AbortSignal
    ): Promise<z.infer<typeof TokenReply>> {
        const res = await this.call('token', TOKEN_URL, {
            signal,
            method: 'POST',
            body: new URLSearchParams({
                ...params,
                client_id: this.client.clientId,
                client_secret: this.client.clientSecret,
            }),
        });
        return this.parse('token', TokenReply, res);
    }

    private async call(
        step: string,
        url: string,
        o: {
            signal: AbortSignal;
            token?: string;
            method?: string;
            json?: unknown;
            body?: RequestInit['body'];
            headers?: Record<string, string>;
            allow404?: boolean;
            timeoutMs?: number;
        }
    ): Promise<Response> {
        let res: Response;
        try {
            res = await this.fetch(url, {
                method: o.method ?? 'GET',
                headers: {
                    ...(o.token && { Authorization: `Bearer ${o.token}` }),
                    ...(o.json !== undefined && {
                        'Content-Type': 'application/json',
                    }),
                    ...o.headers,
                },
                body: o.json !== undefined ? JSON.stringify(o.json) : o.body,
                redirect: 'manual',
                signal: AbortSignal.any([
                    o.signal,
                    AbortSignal.timeout(o.timeoutMs ?? CALL_TIMEOUT_MS),
                ]),
            });
        } catch {
            throw new DriveError('failed', `${step}: no answer from Google`);
        }
        if (res.ok || (o.allow404 && res.status === 404)) return res;
        const reason = await reasonOf(res);
        throw new DriveError(
            KINDS[reason] ?? 'failed',
            `${step}: ${res.status} ${reason}`
        );
    }

    private async parse<T>(
        step: string,
        schema: z.ZodType<T>,
        res: Response
    ): Promise<T> {
        const parsed = schema.safeParse(await res.json().catch(() => null));
        if (parsed.success) return parsed.data;
        throw new DriveError('failed', `${step}: unexpected answer`);
    }
}

// The access token goes along to this address, so it must be Google's.
function uploadSession(location: string | null): string {
    const url = location ? URL.parse(location) : null;
    if (
        url?.protocol !== 'https:' ||
        !url.hostname.endsWith('.googleapis.com')
    ) {
        throw new DriveError('failed', 'upload start: no upload address');
    }
    return url.href;
}
