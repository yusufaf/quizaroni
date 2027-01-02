import {
    isShareToken,
    isValidUsername,
    PROFILE_REPORT_REASONS,
    REPORT_DETAILS_MAX_CHARS,
    REPORT_REASONS,
} from '@quizaroni/shared-types';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { requireFeature } from '../http/feature-gate';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { FixedWindowLimiter } from '../http/rate-limit';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import type { Mailer } from '../mail/mailer';
import type { ProfilesMode } from '../profiles/access';
import { createProfileReport } from '../profiles/reports';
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

const Details = z.string().trim().max(REPORT_DETAILS_MAX_CHARS).optional();

const ReportBody = z.strictObject({
    // The id or the share link's token, whichever the reporter opened it by.
    studysetUUID: z
        .string()
        .refine((ref) => isStudysetUUID(ref) || isShareToken(ref)),
    reason: z.enum(REPORT_REASONS),
    details: Details,
});

const ProfileReportBody = z.strictObject({
    username: z.string().refine(isValidUsername),
    reason: z.enum(PROFILE_REPORT_REASONS),
    details: Details,
});

export function reportRoutes(
    deps: {
        db: Db;
        auth: AuthHandle;
        mailer: Mailer;
        publish: boolean;
        profiles: () => ProfilesMode;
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

    // Reports the body, within the person's limit for both kinds together. Only
    // one that is stored counts.
    const submit = async <T extends { details?: string }>(
        c: Context<SessionEnv>,
        schema: z.ZodType<T>,
        store: (
            body: Omit<T, 'details'> & { details: string | null },
            reporterId: string
        ) =>
            | 'not_found'
            | 'own_set'
            | 'own_profile'
            | 'already_reported'
            | 'created'
    ) => {
        const body = await readJsonBody(c);
        const parsed =
            body === INVALID_JSON ? undefined : schema.safeParse(body);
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
        let stored = false;
        try {
            const status = store(
                { ...parsed.data, details: parsed.data.details || null },
                userId
            );
            stored = status === 'created';
            switch (status) {
                case 'not_found':
                    return c.json({ message: 'Not found' }, 404);
                case 'own_set':
                    return c.json(
                        { message: 'Cannot report your own set' },
                        403
                    );
                case 'own_profile':
                    return c.json(
                        { message: 'Cannot report your own profile' },
                        403
                    );
                case 'already_reported':
                    return c.json({ status: 'already_reported' });
                case 'created':
                    return c.json({ status: 'reported' });
            }
        } finally {
            if (!stored) perUser.release(userId);
        }
    };

    const limitBody = bodyLimit({
        maxSize: BODY_LIMIT_BYTES,
        onError: (c) => c.json({ message: 'Payload too large' }, 413),
    });

    routes.use('*', noStore());

    routes.post(
        '/',
        requireFeature(deps.publish),
        requireSession(deps.auth),
        limitBody,
        (c) =>
            submit(c, ReportBody, (body, reporterId) => {
                const result = createReport(deps.db, { ...body, reporterId });
                if (result.status === 'created' && result.firstOpen) {
                    notify?.({
                        studysetUUID: result.studysetUUID,
                        ref: body.studysetUUID,
                        title: result.title,
                        reason: body.reason,
                        details: body.details,
                    });
                }
                return result.status;
            })
    );

    routes.post(
        '/profile',
        (c, next) => requireFeature(deps.profiles() !== 'off')(c, next),
        requireSession(deps.auth),
        limitBody,
        (c) =>
            submit(c, ProfileReportBody, (body, reporterId) => {
                const result = createProfileReport(deps.db, deps.profiles(), {
                    ...body,
                    reporterId,
                });
                if (result.status === 'created' && result.firstOpen) {
                    notify?.({
                        username: result.username,
                        about: result.about,
                        reason: body.reason,
                        details: body.details,
                    });
                }
                return result.status;
            })
    );

    return routes;
}
