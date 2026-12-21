import {
    appendFileSync,
    readFileSync,
    rmSync,
    statSync,
} from 'node:fs';
import { eq } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { sessionUnlessRead, type SessionEnv } from '../http/session';
import { publicFileKeys } from '../public/views';
import { canReadStudyset, type ReadRules } from '../studysets/access';
import { message } from '../studysets/respond';
import {
    attachCardFile,
    ownedRow,
} from '../studysets/store';
import { isStudysetUUID } from '../studysets/updates';
import { isPlainObject } from '../users/metadata';
import {
    fileURL,
    isAvatarKey,
    isCardFileKey,
    MAX_CARD_FILE_BYTES,
    MAX_PART_BYTES,
    MAX_UPLOAD_PARTS,
} from './keys';
import {
    AVATAR_TYPES,
    CARD_FILE_TYPES,
    DECLARED_CARD_TYPES,
    SNIFF_BYTES,
    sniffContentType,
} from './sniff';
import type { FileStore } from './store';
import type { UploadRegistry, UploadSession } from './uploads';

const JSON_BODY_LIMIT = 16 * 1024;
const PART_NUMBER = /^\d{1,2}$/;

// The one read check for card files: the set's owner, or anyone who may
// read the set (canReadStudyset) for an image one of its cards shows.
export function canReadCardFile(
    db: Db,
    userId: string | undefined,
    key: string,
    o: ReadRules
): boolean {
    const setId = key.split('/')[0]!;
    const row = db
        .select({ ownerId: studyset.ownerId, cards: studyset.cards })
        .from(studyset)
        .where(eq(studyset.studysetUUID, setId))
        .get();
    if (!row) return false;
    if (userId !== undefined && row.ownerId === userId) return true;
    return (
        canReadStudyset(db, userId, setId, o) &&
        publicFileKeys({ studysetUUID: setId, cards: row.cards }).has(key)
    );
}

export function canReadAvatar(userId: string, key: string): boolean {
    return key.split('/')[1] === userId;
}

function etagMatches(header: string | undefined, etag: string): boolean {
    if (!header) return false;
    return header
        .split(',')
        .map((tag) => tag.trim().replace(/^W\//, ''))
        .some((tag) => tag === '*' || tag === etag);
}

type Deps = {
    db: Db;
    auth: AuthHandle;
    files: FileStore;
    uploads: UploadRegistry;
    classes: boolean;
    publish: boolean;
};

export function fileRoutes(deps: Deps): Hono<SessionEnv> {
    const { db, files, uploads } = deps;
    const rules = { classes: deps.classes, publish: deps.publish };
    const routes = new Hono<SessionEnv>();

    routes.use('*', sessionUnlessRead(deps.auth));
    routes.use('*', async (c, next) => {
        if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
            c.header('Cache-Control', 'no-store');
        }
        await next();
    });
    routes.post(
        '*',
        bodyLimit({
            maxSize: JSON_BODY_LIMIT,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        })
    );

    routes.post('/initiate-multipart-upload', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        const userId = c.get('userId');
        if (!isStudysetUUID(body.studysetUUID)) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        if (!ownedRow(db, userId, body.studysetUUID)) {
            return message(c, 'Forbidden', 403);
        }
        const declared = body.contentType;
        if (
            typeof declared === 'string' &&
            declared !== '' &&
            !DECLARED_CARD_TYPES.has(declared.toLowerCase())
        ) {
            return message(c, 'Unsupported file type', 415);
        }
        const session = uploads.start(userId, body.studysetUUID);
        if (session === 'too_many') {
            return c.json({ message: 'Too many uploads in progress' }, 429);
        }
        return c.json({ key: session.key, uploadId: session.uploadId });
    });

    routes.post('/get-multipart-signed-upload-urls', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        const session = uploads.get(body.uploadId, c.get('userId'));
        if (!session || session.key !== body.key) {
            return message(c, 'Upload not found', 404);
        }
        const numParts = body.numParts;
        const partURLs = (count: number) => {
            const signedURLs: Record<string, string> = {};
            for (let i = 0; i < count; i++) {
                signedURLs[String(i)] =
                    `/api/files/upload-part/${session.uploadId}/${i + 1}`;
            }
            return c.json({ signedURLs });
        };
        // A retry after a lost response gets the same URLs; a different count
        // would leave parts recorded under the old one.
        if (session.numParts !== undefined) {
            return numParts === session.numParts
                ? partURLs(numParts)
                : message(c, 'Upload already started', 409);
        }
        if (
            typeof numParts !== 'number' ||
            !Number.isInteger(numParts) ||
            numParts < 1 ||
            numParts > MAX_UPLOAD_PARTS
        ) {
            // The client can't recover from this, so the slot is freed.
            uploads.fail(session);
            return message(c, 'Invalid numParts', 400);
        }
        session.numParts = numParts;
        return partURLs(numParts);
    });

    // Parts are streamed to disk and counted chunk by chunk. Each chunk is
    // added to the session before the next await, so parts sent in parallel
    // can't pass the per-file cap together.
    routes.put('/upload-part/:uploadId/:partNumber', async (c) => {
        const session = uploads.get(c.req.param('uploadId'), c.get('userId'));
        if (!session) return message(c, 'Upload not found', 404);
        if (session.completing) {
            return message(c, 'Upload is completing', 409);
        }
        const raw = c.req.param('partNumber');
        const n = PART_NUMBER.test(raw) ? Number(raw) : NaN;
        if (!session.numParts || !(n >= 1 && n <= session.numParts)) {
            return message(c, 'Invalid part number', 400);
        }
        if (session.inflight.has(n)) {
            return message(c, 'Part upload in progress', 409);
        }
        const declaredLength = c.req.header('content-length');
        if (
            declaredLength !== undefined &&
            Number(declaredLength) > MAX_PART_BYTES
        ) {
            uploads.fail(session);
            return message(c, 'Part too large', 413);
        }
        const body = c.req.raw.body;
        if (!body) return message(c, 'Missing body', 400);

        // A FileSink doesn't truncate an existing file, so a repeat PUT
        // removes the old part first.
        const partPath = files.stagingPath(session.uploadId, String(n));
        session.parts.delete(n);
        session.inflight.set(n, 0);
        rmSync(partPath, { force: true });

        const sink = Bun.file(partPath).writer();
        const hasher = new Bun.CryptoHasher('sha256');
        let size = 0;
        let refused: 'Part too large' | 'File too large' | undefined;
        try {
            for await (const chunk of body) {
                size += chunk.byteLength;
                session.inflight.set(n, size);
                if (size > MAX_PART_BYTES) {
                    refused = 'Part too large';
                    break;
                }
                if (
                    size + uploads.reservedBytes(session, n) >
                    MAX_CARD_FILE_BYTES
                ) {
                    refused = 'File too large';
                    break;
                }
                hasher.update(chunk);
                await sink.write(chunk);
            }
            await sink.end();
            if (refused) {
                rmSync(partPath, { force: true });
                uploads.fail(session);
                return message(c, refused, 413);
            }
            const etag = `"${hasher.digest('hex')}"`;
            session.parts.set(n, { etag, size });
            c.header('ETag', etag);
            return c.body(null, 200);
        } catch (err) {
            try {
                await sink.end();
            } catch {
                // keep the original error
            }
            rmSync(partPath, { force: true });
            throw err;
        } finally {
            session.inflight.delete(n);
            if (session.failed) uploads.sweep();
        }
    });

    routes.post('/complete-multipart-upload', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        const userId = c.get('userId');
        const { key } = body;
        if (
            !isCardFileKey(key) ||
            (body.studysetUUID !== undefined &&
                body.studysetUUID !== key.split('/')[0])
        ) {
            return message(c, 'Invalid file key', 400);
        }
        const session = uploads.get(body.uploadId, userId);
        if (!session || session.key !== key) {
            return message(c, 'Upload not found', 404);
        }
        if (session.completing) {
            return message(c, 'Upload is completing', 409);
        }
        if (session.inflight.size > 0) {
            return message(c, 'Part upload in progress', 409);
        }
        if (!partsMatch(session, body.parts)) {
            return message(c, 'Invalid parts', 400);
        }
        let recorded = 0;
        for (const part of session.parts.values()) recorded += part.size;
        if (recorded > MAX_CARD_FILE_BYTES) {
            return message(c, 'File too large', 413);
        }

        session.completing = true;
        try {
            return await assembleAndAttach(c, deps, session, key, body);
        } finally {
            uploads.finish(session.uploadId);
        }
    });

    const serve = async (c: Context<SessionEnv>, key: string) => {
        // Unset for an anonymous read (sessionUnlessRead).
        const userId = c.get('userId') as string | undefined;
        if (isAvatarKey(key) && userId === undefined) {
            return c.json({ message: 'Unauthorized' }, 401);
        }
        const allowed: readonly string[] | undefined = isCardFileKey(key)
            ? canReadCardFile(db, userId, key, rules)
                ? CARD_FILE_TYPES
                : undefined
            : isAvatarKey(key) && canReadAvatar(userId!, key)
              ? AVATAR_TYPES
              : undefined;
        if (!allowed) return message(c, 'Not found', 404);
        const head = await files.head(key);
        if (!head) return message(c, 'Not found', 404);

        // Keys never get new bytes, so the file id is a strong validator.
        // The read check above runs on every revalidation too.
        const etag = `"${key.split('/').pop()}"`;
        const cacheControl = 'private, no-cache';
        if (etagMatches(c.req.header('if-none-match'), etag)) {
            return new Response(null, {
                status: 304,
                headers: { ETag: etag, 'Cache-Control': cacheControl },
            });
        }
        const inline = head.type !== undefined && allowed.includes(head.type);
        return new Response(Bun.file(head.path), {
            headers: {
                'Content-Type': inline ? head.type! : 'application/octet-stream',
                'Content-Disposition': inline ? 'inline' : 'attachment',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
                'Cross-Origin-Resource-Policy': 'same-origin',
                'Cache-Control': cacheControl,
                ETag: etag,
            },
        });
    };

    routes.get('/avatars/:userId/:fileUUID', (c) =>
        serve(c, `avatars/${c.req.param('userId')}/${c.req.param('fileUUID')}`)
    );
    routes.get('/:studysetUUID/:fileUUID', (c) =>
        serve(c, `${c.req.param('studysetUUID')}/${c.req.param('fileUUID')}`)
    );

    return routes;
}

function partsMatch(session: UploadSession, parts: unknown): boolean {
    if (!session.numParts || !Array.isArray(parts)) return false;
    if (parts.length !== session.numParts) return false;
    return parts.every((part, i) => {
        if (!isPlainObject(part) || part.PartNumber !== i + 1) return false;
        const recorded = session.parts.get(i + 1);
        return recorded !== undefined && recorded.etag === part.ETag;
    });
}

async function assembleAndAttach(
    c: Context<SessionEnv>,
    deps: Deps,
    session: UploadSession,
    key: string,
    body: Record<string, unknown>
): Promise<Response> {
    const { db, files } = deps;
    const userId = c.get('userId');
    const assembled = files.stagingPath(session.uploadId, 'assembled');
    rmSync(assembled, { force: true });
    for (let n = 1; n <= session.numParts!; n++) {
        appendFileSync(
            assembled,
            readFileSync(files.stagingPath(session.uploadId, String(n)))
        );
    }
    // The bytes on disk decide the size and the type.
    const size = statSync(assembled).size;
    if (size > MAX_CARD_FILE_BYTES) return message(c, 'File too large', 413);
    const head = new Uint8Array(
        await Bun.file(assembled).slice(0, SNIFF_BYTES).arrayBuffer()
    );
    if (!sniffContentType(head)) {
        return message(c, 'Unsupported file type', 415);
    }
    files.place(assembled, key);

    const setId = key.split('/')[0]!;
    const fileName =
        typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const name = fileName ? fileName.slice(0, 255) : key.split('/').pop()!;
    const uploadedAt = new Date().toISOString();
    const file = { name, key, size, signedURL: fileURL(key), uploadedAt };
    const { cardUUID, association } = body;
    let attached = false;
    try {
        if (
            typeof cardUUID === 'string' &&
            (association === 'term' || association === 'definition')
        ) {
            const result = attachCardFile(db, userId, setId, cardUUID, {
                ...file,
                association,
            });
            if (result === 'not_found') {
                files.remove(key);
                return message(c, 'Study set not found', 404);
            }
            attached = result === 'attached';
        } else if (!ownedRow(db, userId, setId)) {
            files.remove(key);
            return message(c, 'Study set not found', 404);
        }
    } catch (err) {
        files.remove(key);
        throw err;
    }
    // False when the card isn't in the stored set (yet), so the editor knows
    // its next save is what adds the file.
    return c.json({ ...file, attached });
}
