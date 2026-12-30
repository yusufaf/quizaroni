import { isShareToken, type PublishError } from '@quizaroni/shared-types';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import type { FileStore } from '../files/store';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { FixedWindowLimiter } from '../http/rate-limit';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import { isPlainObject } from '../users/metadata';
import {
    duplicateStudysets,
    MAX_BATCH_DUPLICATES,
} from './duplicate';
import { addLabelRoutes } from './label-routes';
import { addNoteRoutes } from './note-routes';
import { copyPublicStudyset } from './copy-public';
import {
    PUBLISH_USER_LIMIT,
    type PublishLimits,
    publishStudyset,
    unpublishStudyset,
} from './publishing';
import type { AccountQuota } from './quota';
import { message } from './respond';
import { shareStudyset, unshareStudyset } from './share-link';
import {
    createStudyset,
    deleteStudyset,
    deleteStudysets,
    getStudyset,
    listStudysets,
    unlistedView,
    updateStudyset,
    type AssignedResult,
    type ConflictResult,
    type StudysetView,
} from './store';
import {
    isStudysetUUID,
    MAX_BATCH_STUDYSETS,
    parseStudysetUpdates,
    parseStudysetUUIDList,
} from './updates';

// Room for a set at its 400 KB cap plus the request wrapping.
const BODY_LIMIT_BYTES = 512 * 1024;

const isRevision = (value: unknown): value is number =>
    Number.isSafeInteger(value);

// Same paths and response shapes as the Lambdas, so the web client and its
// SyncEngine are unchanged.
export function studysetRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    files: FileStore;
    quota: AccountQuota;
    classes: boolean;
    // Publishing to Explore and sharing by link (QZ_PUBLISH). While off, both
    // are refused and no set reads as listed or shared, even to its owner.
    publish: boolean;
    /** Sets each account can have on Explore; 0 means no limit. */
    maxPublishedSets: number;
    /** Tests only: the hourly limit on new publishes. */
    publishLimit?: { windowMs: number; max: number };
}): Hono<SessionEnv> {
    const { db, files, quota } = deps;
    const publishLimits: PublishLimits = {
        maxPublished: deps.maxPublishedSets,
        perHour: new FixedWindowLimiter(deps.publishLimit ?? PUBLISH_USER_LIMIT),
    };
    const routes = new Hono<SessionEnv>();
    const present = (view: StudysetView) =>
        deps.publish ? view : unlistedView(view);
    const conflict = (c: Context, result: ConflictResult) =>
        c.json(
            {
                message: 'Study set changed since it was loaded',
                studyset: present(result.studyset),
            },
            409
        );

    const assigned = (c: Context, { studysets }: AssignedResult) =>
        c.json(
            {
                message: 'Study set is assigned in a class',
                code: 'STUDYSET_ASSIGNED',
                studysets,
            },
            409
        );

    routes.use('*', noStore());
    routes.use('*', requireSession(deps.auth));
    routes.use(
        '*',
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        })
    );

    addNoteRoutes(routes, db, present);
    addLabelRoutes(routes, db);

    routes.post('/get-all-studysets', (c) =>
        c.json({
            studysets: listStudysets(db, c.get('userId')).map(present),
        })
    );

    // Any miss is a 404, as with the Lambda: ViewStudySet shows its "private
    // or does not exist" page only for a 404.
    routes.post('/get-studyset', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        const studyset = isStudysetUUID(body.studysetUUID)
            ? getStudyset(db, c.get('userId'), body.studysetUUID)
            : null;
        if (!studyset) {
            return message(c, 'Study set not found in your library.', 404);
        }
        return c.json({
            message: 'Successfully retrieved study set data',
            studyset: present(studyset),
        });
    });

    // The UI sends no body and gets a new set; the SyncEngine sends
    // `{ studyset }` with the id it made offline.
    routes.post('/create-studyset', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        let input: Parameters<typeof createStudyset>[2] = {};
        if (body.studyset !== undefined) {
            if (!isPlainObject(body.studyset)) {
                return message(c, 'Invalid studyset', 400);
            }
            if (!isStudysetUUID(body.studyset.studysetUUID)) {
                return message(c, 'Invalid studysetUUID', 400);
            }
            const parsed = parseStudysetUpdates(body.studyset, false);
            if (!parsed.ok) return message(c, parsed.message, parsed.status);
            input = {
                studysetUUID: body.studyset.studysetUUID,
                write: parsed.value,
            };
        }
        const result = createStudyset(
            db,
            c.get('userId'),
            input,
            undefined,
            quota
        );
        if (result.status === 'forbidden') {
            return message(c, 'Forbidden', 403);
        }
        if (result.status === 'conflict') return conflict(c, result);
        // A repeated create can drop copies the first one made. They stay on
        // disk: no revision was checked, and their source may be gone by now.
        files.copyAll(result.fileCopies);
        return c.json({
            message: 'Successfully created study set',
            studyset: present(result.studyset),
        });
    });

    // Card files combined from another set get their own copies, made after
    // the set is saved.
    routes.post('/update-studyset', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        if (!isStudysetUUID(body.studysetUUID)) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        const parsed = parseStudysetUpdates(
            body.updates,
            body.isMetadataUpdate === true
        );
        if (!parsed.ok) return message(c, parsed.message, parsed.status);
        const { baseRevision } = body;
        if (baseRevision !== undefined && !isRevision(baseRevision)) {
            return message(c, 'Invalid baseRevision', 400);
        }
        const result = updateStudyset(
            db,
            c.get('userId'),
            body.studysetUUID,
            parsed.value,
            undefined,
            baseRevision,
            quota
        );
        if (result.status === 'not_found') {
            return message(c, 'Study set not found', 404);
        }
        if (result.status === 'forbidden') {
            return message(c, 'Forbidden', 403);
        }
        if (result.status === 'conflict') return conflict(c, result);
        files.copyAll(result.fileCopies);
        // Deleting can't be undone, so only a save known to be built from the
        // current set does it. A client that sends no revision may have
        // dropped an upload it never saw.
        if (baseRevision !== undefined) {
            files.removeCardFiles(result.droppedFiles ?? []);
        }
        return c.json({
            message: 'Successfully updated study set',
            studyset: present(result.studyset),
            // While publishing is off the set wasn't on Explore or open by
            // link, so there's nothing to tell the owner; the row still changes.
            ...(deps.publish &&
                result.unpublished && { unpublished: result.unpublished }),
            ...(deps.publish &&
                result.linkTurnedOff && { linkTurnedOff: true }),
        });
    });

    routes.post('/delete-studyset', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        if (!isStudysetUUID(body.studysetUUID)) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        const result = deleteStudyset(db, c.get('userId'), body.studysetUUID);
        if (result === 'not_owner') {
            return message(c, 'Study set not found', 404);
        }
        if (typeof result === 'object') return assigned(c, result);
        if (result === 'deleted') files.deleteStudysetFiles([body.studysetUUID]);
        return c.json({ message: 'Successfully deleted study set' });
    });

    routes.post('/duplicate-studyset', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        if (!isStudysetUUID(body.studysetUUID)) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        const result = duplicateStudysets(
            db,
            c.get('userId'),
            [body.studysetUUID],
            undefined,
            quota
        );
        if (result.status === 'not_found') {
            return message(c, 'Study set not found', 404);
        }
        files.copyAll(result.fileCopies);
        return c.json({
            message: 'Successfully duplicated study set',
            studyset: result.studysets[0],
        });
    });

    routes.post('/batch-duplicate-studysets', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        const ids = parseStudysetUUIDList(
            body.studysetUUIDs,
            MAX_BATCH_DUPLICATES
        );
        if (!ids.ok) return message(c, ids.message, ids.status);
        const result = duplicateStudysets(
            db,
            c.get('userId'),
            ids.value,
            undefined,
            quota
        );
        if (result.status === 'not_found') {
            return message(c, 'Study set not found', 404);
        }
        files.copyAll(result.fileCopies);
        return c.json({
            message: 'Successfully duplicated study sets',
            studysetUUIDs: result.studysets.map((s) => s.studysetUUID),
        });
    });

    // Saving someone's public set, one shared by link (named by the link's
    // token) or one shared with the caller's class makes the caller a private
    // copy.
    routes.post('/copy-public-studyset', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        if (
            !isStudysetUUID(body.studysetUUID) &&
            !isShareToken(body.studysetUUID)
        ) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        const result = copyPublicStudyset(
            db,
            c.get('userId'),
            body.studysetUUID,
            { classes: deps.classes, publish: deps.publish },
            undefined,
            quota
        );
        if (result.status === 'not_found') {
            return message(
                c,
                'This study set is private or does not exist.',
                404
            );
        }
        files.copyAll(result.fileCopies);
        return c.json({
            message: 'Successfully saved study set',
            studyset: result.studyset,
        });
    });

    routes.post('/publish-studyset', async (c) => {
        if (!deps.publish) return message(c, 'Not found', 404);
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        if (!isStudysetUUID(body.studysetUUID)) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        const result = publishStudyset(
            db,
            c.get('userId'),
            body.studysetUUID,
            body.subject,
            new Date(),
            publishLimits
        );
        if (result.status === 'not_found') {
            return message(c, 'Study set not found', 404);
        }
        if (result.status === 'refused') {
            return c.json(
                {
                    message: 'Study set cannot be published',
                    errors: result.errors,
                },
                400
            );
        }
        if (result.status === 'rate_limited') {
            c.header('Retry-After', String(result.retryAfterSeconds));
            const errors: PublishError[] = [{ code: 'publishRateLimited' }];
            return c.json(
                { message: 'Too many sets published. Try again later.', errors },
                429
            );
        }
        return c.json({
            message: 'Published study set',
            studyset: result.studyset,
        });
    });

    routes.post('/unpublish-studyset', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        if (!isStudysetUUID(body.studysetUUID)) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        const result = unpublishStudyset(db, c.get('userId'), body.studysetUUID);
        if (result.status === 'not_found') {
            return message(c, 'Study set not found', 404);
        }
        return c.json({
            message: 'Unpublished study set',
            studyset: present(result.studyset),
        });
    });

    routes.post('/share-studyset', async (c) => {
        if (!deps.publish) return message(c, 'Not found', 404);
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        if (!isStudysetUUID(body.studysetUUID)) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        const result = shareStudyset(db, c.get('userId'), body.studysetUUID);
        if (result.status === 'not_found') {
            return message(c, 'Study set not found', 404);
        }
        if (result.status === 'refused') {
            return c.json(
                {
                    message: 'Study set cannot be shared',
                    errors: result.errors,
                },
                400
            );
        }
        return c.json({
            message: 'Shared study set by link',
            studyset: present(result.studyset),
        });
    });

    // Works while publishing is off, so an owner can always take a link down.
    routes.post('/unshare-studyset', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        if (!isStudysetUUID(body.studysetUUID)) {
            return message(c, 'Invalid studysetUUID', 400);
        }
        const result = unshareStudyset(db, c.get('userId'), body.studysetUUID);
        if (result.status === 'not_found') {
            return message(c, 'Study set not found', 404);
        }
        return c.json({
            message: 'Turned off the share link',
            studyset: present(result.studyset),
        });
    });

    routes.post('/batch-delete-studysets', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) return message(c, 'Invalid JSON', 400);
        const ids = parseStudysetUUIDList(
            body.studysetUUIDs,
            MAX_BATCH_STUDYSETS
        );
        if (!ids.ok) return message(c, ids.message, ids.status);
        const result = deleteStudysets(db, c.get('userId'), ids.value);
        if (result.status === 'assigned') return assigned(c, result);
        files.deleteStudysetFiles(result.ids);
        return c.json({
            message: 'Successfully deleted study sets',
            deletedStudysetUUIDs: result.ids,
        });
    });

    return routes;
}
