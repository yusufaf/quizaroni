import {
    isShareToken,
    REPORT_DETAILS_MAX_CHARS,
    REPORT_REASONS,
} from '@quizaroni/shared-types';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { requireFeature } from '../http/feature-gate';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { FixedWindowLimiter } from '../http/rate-limit';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import type { Mailer } from '../mail/mailer';
import { isStudysetUUID } from '../studysets/updates';
import { createReportNotifier } from './notice';
import { createReport } from './reports';

export const REPORT_USER_LIMIT = { windowMs: 60 * 60_000, max: 10 };

const BODY_LIMIT_BYTES = 16 * 1024;

type Limit = { windowMs: number; max: number };

export type ReportDeps = {
    /** The operator's address (QZ_REPORT_NOTIFY_EMAIL); omitted means no emails. */
    notifyTo?: string;
    noticeLimit?: Limit;
    userLimit?: Limit;
};

const ReportBody = z.strictObject({
    // The id or the share link's token, whichever the reporter opened it by.
    studysetUUID: z
        .string()
        .refine((ref) => isStudysetUUID(ref) || isShareToken(ref)),
    reason: z.enum(REPORT_REASONS),
    details: z.string().trim().max(REPORT_DETAILS_MAX_CHARS).optional(),
});

export function reportRoutes(
    deps: {
        db: Db;
        auth: AuthHandle;
        mailer: Mailer;
        publish: boolean;
    } & ReportDeps
): Hono<SessionEnv> {
    const perUser = new FixedWindowLimiter(deps.userLimit ?? REPORT_USER_LIMIT);
    const notify =
        deps.notifyTo === undefined
            ? undefined
            : createReportNotifier({
                  mailer: deps.mailer,
                  to: deps.notifyTo,
                  publicUrl: () => deps.auth().publicUrl,
                  limit: deps.noticeLimit,
              });
    const routes = new Hono<SessionEnv>();

    routes.use('*', noStore());

    routes.post(
        '/',
        requireFeature(deps.publish),
        requireSession(deps.auth),
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const body = await readJsonBody(c);
            const parsed =
                body === INVALID_JSON ? undefined : ReportBody.safeParse(body);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const userId = c.get('userId');
            const slot = perUser.take(userId);
            if (!slot.ok) {
                c.header('Retry-After', String(slot.retryAfterSeconds));
                return c.json(
                    { message: 'Too many reports. Try again later.' },
                    429
                );
            }
            const { studysetUUID, reason } = parsed.data;
            const details = parsed.data.details || null;
            let stored = false;
            try {
                const result = createReport(deps.db, {
                    studysetUUID,
                    reporterId: userId,
                    reason,
                    details,
                });
                stored = result.status === 'created';
                switch (result.status) {
                    case 'not_found':
                        return c.json({ message: 'Not found' }, 404);
                    case 'own_set':
                        return c.json(
                            { message: 'Cannot report your own set' },
                            403
                        );
                    case 'already_reported':
                        return c.json({ status: 'already_reported' });
                    case 'created':
                        if (result.firstOpen) {
                            notify?.({
                                studysetUUID: result.studysetUUID,
                                ref: studysetUUID,
                                title: result.title,
                                reason,
                                details,
                            });
                        }
                        return c.json({ status: 'reported' });
                }
            } finally {
                if (!stored) perUser.release(userId);
            }
        }
    );

    return routes;
}
