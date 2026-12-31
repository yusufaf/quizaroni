import { writeFileSync } from 'node:fs';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { storeCardFile } from '../files/attach';
import { LOWER_UUID } from '../files/keys';
import { SNIFF_BYTES, sniffContentType } from '../files/sniff';
import type { FileStore } from '../files/store';
import { requireFeature } from '../http/feature-gate';
import { setIdleTimeout } from '../http/idle-timeout';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { FixedWindowLimiter } from '../http/rate-limit';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import type { Mailer } from '../mail/mailer';
import type { AccountQuota } from '../studysets/quota';
import { ownedRow, type Row, toView } from '../studysets/store';
import { isStudysetUUID } from '../studysets/updates';
import { isPlainObject, type JsonObject } from '../users/metadata';
import {
    Commons,
    CommonsBusyError,
    CommonsError,
    type CommonsFetch,
    type SearchPage,
    searchWords,
} from './commons';
import { createImageReportNotifier } from './report-notice';
import { hiddenByReport, reportImage } from './reports';
import { isRefusedSearch } from './safety';

export const SEARCH_RATE_LIMIT = { windowMs: 60_000, max: 30 } as const;
export const IMPORT_RATE_LIMIT = { windowMs: 60_000, max: 20 } as const;
export const REPORT_RATE_LIMIT = { windowMs: 60 * 60_000, max: 10 } as const;

export type ImageDeps = {
    enabled: boolean;
    fetch?: CommonsFetch;
    commons?: Commons;
    searchLimiter?: FixedWindowLimiter;
    importLimiter?: FixedWindowLimiter;
    reportLimiter?: FixedWindowLimiter;
    /** The operator's address (QZ_REPORT_NOTIFY_EMAIL); omitted means no emails. */
    notifyTo?: string;
};

// Under the 10 idle seconds after which Bun closes a request.
const SEARCH_TIMEOUT_MS = 8_000;
const IMPORT_TIMEOUT_MS = 30_000;

const SearchQuery = z.object({
    q: z.string().max(200),
    cursor: z
        .string()
        .regex(/^\d{1,4}$/)
        .optional(),
    animated: z.literal('1').optional(),
});

const ImportBody = z.strictObject({
    pageId: z.int().positive(),
    /** Made once per choice by the client, and kept when it retries. */
    importId: z.string().regex(LOWER_UUID),
    studysetUUID: z.string().refine(isStudysetUUID),
    cardUUID: z.string().min(1).max(100),
    association: z.enum(['term', 'definition']),
});

const ReportBody = z.strictObject({ pageId: z.int().positive() });

// The same import gets the same file id, so a retry finds what the first try
// stored. The page is part of it: a stored file never gets other bytes.
function fileIdOf(importId: string, pageId: number): string {
    return new Bun.CryptoHasher('sha256')
        .update(`${importId}:${pageId}`)
        .digest('hex')
        .slice(0, 32)
        .replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

function fileOnCard(row: Row, key: string): JsonObject | undefined {
    for (const card of toView(row).cards) {
        if (!Array.isArray(card.files)) continue;
        const file = card.files.find(
            (f: unknown) => isPlainObject(f) && f.key === key
        );
        if (file) return file as JsonObject;
    }
    return undefined;
}

// Never logs what was searched for.
function failure(c: Context<SessionEnv>, err: unknown): Response {
    if (err instanceof CommonsBusyError) {
        c.header('Retry-After', String(err.retryAfterSeconds));
        return c.json({ message: 'Image search is busy. Try again.' }, 503);
    }
    if (err instanceof CommonsError) {
        console.warn(err.message);
        return c.json({ message: 'Could not reach Wikimedia Commons' }, 502);
    }
    const name = (err as { name?: unknown })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
        return c.json({ message: 'Wikimedia Commons took too long' }, 504);
    }
    throw err;
}

export function imageRoutes(
    deps: {
        db: Db;
        auth: AuthHandle;
        files: FileStore;
        quota: AccountQuota;
        version: string;
        mailer: Mailer;
    } & ImageDeps
): Hono<SessionEnv> {
    const { db, files, quota } = deps;
    const commons =
        deps.commons ??
        new Commons({ version: deps.version, fetch: deps.fetch });
    const searchLimiter =
        deps.searchLimiter ?? new FixedWindowLimiter(SEARCH_RATE_LIMIT);
    const importLimiter =
        deps.importLimiter ?? new FixedWindowLimiter(IMPORT_RATE_LIMIT);
    const reportLimiter =
        deps.reportLimiter ?? new FixedWindowLimiter(REPORT_RATE_LIMIT);
    const notifyReport =
        deps.notifyTo === undefined
            ? undefined
            : createImageReportNotifier({
                  mailer: deps.mailer,
                  to: deps.notifyTo,
                  publicUrl: () => deps.auth().publicUrl,
              });
    const importing = new Map<string, Promise<unknown>>();
    const routes = new Hono<SessionEnv>();

    const limitedBy =
        (limiter: FixedWindowLimiter): MiddlewareHandler<SessionEnv> =>
        async (c, next) => {
            const taken = limiter.take(c.get('userId'));
            if (!taken.ok) {
                c.header('Retry-After', String(taken.retryAfterSeconds));
                return c.json(
                    { message: 'Too many requests. Try again shortly.' },
                    429
                );
            }
            return next();
        };

    routes.use('*', noStore());

    routes.get('/status', (c) => c.json({ enabled: deps.enabled }));

    routes.get(
        '/search',
        requireFeature(deps.enabled),
        requireSession(deps.auth),
        limitedBy(searchLimiter),
        async (c) => {
            const parsed = SearchQuery.safeParse(c.req.query());
            const words = parsed.success ? searchWords(parsed.data.q) : '';
            if (!parsed.success || !words) {
                return c.json({ message: 'Invalid search' }, 400);
            }
            if (isRefusedSearch(words)) {
                return c.json<SearchPage>({ images: [], hidden: true });
            }
            try {
                const page = await commons.search(
                    words,
                    parsed.data.cursor,
                    SEARCH_TIMEOUT_MS,
                    parsed.data.animated === '1'
                );
                // Not part of the cached page: a report counts at once.
                const reported = hiddenByReport(
                    db,
                    page.images.map((image) => image.pageId)
                );
                if (reported.size === 0) return c.json(page);
                return c.json<SearchPage>({
                    ...page,
                    images: page.images.filter(
                        (image) => !reported.has(image.pageId)
                    ),
                    hidden: true,
                });
            } catch (err) {
                return failure(c, err);
            }
        }
    );

    async function importImage(
        c: Context<SessionEnv>,
        body: z.infer<typeof ImportBody>,
        signal: AbortSignal
    ): Promise<Response> {
        const userId = c.get('userId');
        const { studysetUUID, cardUUID, association, importId } = body;
        const isReported = () => hiddenByReport(db, [body.pageId]).size > 0;
        const row = ownedRow(db, userId, studysetUUID);
        if (!row) return c.json({ message: 'Study set not found' }, 404);
        const key = `${studysetUUID}/${fileIdOf(importId, body.pageId)}`;
        const existing = fileOnCard(row, key);
        if (existing) return c.json({ ...existing, attached: true });
        // A file already there is this import's own first try.
        if (files.fileBytes(key) === 0) quota.assertStorage(db, userId, 1);

        const image = isReported()
            ? undefined
            : await commons.lookup(body.pageId, signal);
        if (!image) {
            return c.json({ message: 'This image is not available' }, 404);
        }
        const bytes = await commons.download(image, signal);
        const type = sniffContentType(bytes.subarray(0, SNIFF_BYTES));
        // The download can take long enough for someone to report the image.
        if (!type?.startsWith('image/') || isReported()) {
            return c.json({ message: 'This image is not available' }, 404);
        }

        const stagingId = crypto.randomUUID();
        try {
            files.openStaging(stagingId);
            const stagedPath = files.stagingPath(stagingId, 'assembled');
            writeFileSync(stagedPath, bytes);
            const result = await storeCardFile(
                { db, files, quota },
                {
                    userId,
                    key,
                    stagedPath,
                    name: image.title,
                    cardUUID,
                    association,
                    credit: image.credit,
                    signal,
                }
            );
            if (result.status !== 'ok') {
                return result.status === 'not_found'
                    ? c.json({ message: 'Study set not found' }, 404)
                    : c.json({ message: 'This image is not available' }, 404);
            }
            return c.json({
                ...result.file,
                association,
                credit: image.credit,
                attached: result.attached,
            });
        } finally {
            files.removeStaging(stagingId);
        }
    }

    routes.post(
        '/import',
        requireFeature(deps.enabled),
        requireSession(deps.auth),
        limitedBy(importLimiter),
        bodyLimit({
            maxSize: 16 * 1024,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const raw = await readJsonBody(c);
            const parsed =
                raw === INVALID_JSON ? undefined : ImportBody.safeParse(raw);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            setIdleTimeout(c, IMPORT_TIMEOUT_MS / 1000 + 5);
            const signal = AbortSignal.any([
                c.req.raw.signal,
                AbortSignal.timeout(IMPORT_TIMEOUT_MS),
            ]);
            // A retry can arrive while the first try is still running.
            const { studysetUUID, importId } = parsed.data;
            const id = `${studysetUUID}/${importId}`;
            const previous = importing.get(id) ?? Promise.resolve();
            const current = previous
                .catch(() => {})
                .then(() => importImage(c, parsed.data, signal));
            importing.set(id, current);
            try {
                return await current;
            } catch (err) {
                return failure(c, err);
            } finally {
                if (importing.get(id) === current) importing.delete(id);
            }
        }
    );

    routes.post(
        '/report',
        requireFeature(deps.enabled),
        requireSession(deps.auth),
        bodyLimit({
            maxSize: 1024,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const raw = await readJsonBody(c);
            const parsed =
                raw === INVALID_JSON ? undefined : ReportBody.safeParse(raw);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const userId = c.get('userId');
            const slot = reportLimiter.take(userId);
            if (!slot.ok) {
                c.header('Retry-After', String(slot.retryAfterSeconds));
                return c.json(
                    { message: 'Too many reports. Try again later.' },
                    429
                );
            }
            const { pageId } = parsed.data;
            const { created, state } = reportImage(db, {
                pageId,
                reporterId: userId,
            });
            if (created) notifyReport?.({ pageId });
            else reportLimiter.release(userId);
            // An admin has already looked at it and decided to show it.
            return c.json({
                status: state === 'allowed' ? 'allowed' : 'reported',
            });
        }
    );

    return routes;
}
