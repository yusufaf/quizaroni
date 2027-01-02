import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import { BRANDING_BODY_LIMIT_BYTES, saveBranding } from '../branding/branding';
import { normalizeEmail } from '../config';
import type { Db } from '../db';
import { user } from '../db/schema';
import { requireFeature } from '../http/feature-gate';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { decideReportedImage, listReportedImages } from '../images/reports';
import { noStore, requireAdmin, type SessionEnv } from '../http/session';
import {
    createInvite,
    findUsableInvite,
    INVITE_DAYS_MAX,
    INVITE_USES_MAX,
    inviteLink,
    listInvites,
    revokeInvite,
} from '../invites/invites';
import type { Mailer } from '../mail/mailer';
import { inviteMessage } from '../mail/messages';
import {
    hideOwnerSets,
    hideSet,
    logHiddenSets,
    unpublishSet,
} from '../moderation/moderation';
import {
    dismissProfileReports,
    listReportedProfiles,
    removeUsername,
    takeDownProfile,
} from '../profiles/reports';
import { deleteReports, listReportedSets } from '../reports/reports';
import {
    approveTeacher,
    declineTeacher,
    listTeacherRequests,
} from '../teachers/teachers';
import type { AccountRemover } from '../users/delete-account';
import { adminUserRoutes } from './user-routes';

const BODY_LIMIT_BYTES = 16 * 1024;

const CreateInviteSchema = z.strictObject({
    email: z.string().optional(),
    days: z.number().int().min(1).max(INVITE_DAYS_MAX).optional(),
    maxUses: z.number().int().min(1).max(INVITE_USES_MAX).optional(),
});

// The username the admin was looking at; null if there was none.
const ProfileActionSchema = z.strictObject({
    username: z.string().nullable(),
});

export function adminRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    mailer: Mailer;
    classes: boolean;
    removeAccount: AccountRemover;
    onBanned: (userId: string) => void;
}): Hono<SessionEnv> {
    const { db, mailer } = deps;
    const routes = new Hono<SessionEnv>();

    routes.use('*', noStore());
    // Before requireAdmin, so with the flag off these paths are 404 for anyone.
    routes.use('/teacher-requests', requireFeature(deps.classes));
    routes.use('/teacher-requests/*', requireFeature(deps.classes));
    routes.use('*', requireAdmin(deps.auth));
    routes.post(
        '*',
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        })
    );

    routes.route('/users', adminUserRoutes(deps));

    routes.put(
        '/branding',
        bodyLimit({
            maxSize: BRANDING_BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const body = await readJsonBody(c);
            if (body === INVALID_JSON) {
                return c.json({ message: 'Invalid JSON' }, 400);
            }
            const result = saveBranding(db, body, new Date());
            return result.ok
                ? c.json(result.branding)
                : c.json({ message: result.message }, 400);
        }
    );

    routes.get('/invites', (c) => c.json({ invites: listInvites(db) }));

    routes.get('/teacher-requests', (c) =>
        c.json({ requests: listTeacherRequests(db) })
    );

    routes.post('/teacher-requests/:userId/approve', (c) => {
        const id = c.req.param('userId');
        return approveTeacher(db, id, c.get('userId'))
            ? c.json({ status: 'approved' })
            : c.json({ message: 'Not found' }, 404);
    });

    routes.post('/teacher-requests/:userId/decline', (c) => {
        const id = c.req.param('userId');
        return declineTeacher(db, id)
            ? c.json({ status: 'none' })
            : c.json({ message: 'Not found' }, 404);
    });

    routes.get('/reports', (c) => c.json({ reports: listReportedSets(db) }));

    routes.post('/reports/:studysetUUID/hide', (c) =>
        hideSet(db, c.req.param('studysetUUID')).status === 'not_found'
            ? c.json({ message: 'Not found' }, 404)
            : c.json({ status: 'hidden' })
    );

    routes.post('/reports/:studysetUUID/unpublish', (c) =>
        unpublishSet(db, c.req.param('studysetUUID')).status === 'not_found'
            ? c.json({ message: 'Not found' }, 404)
            : c.json({ status: 'unpublished' })
    );

    routes.post('/reports/:studysetUUID/dismiss', (c) =>
        deleteReports(db, c.req.param('studysetUUID'))
            ? c.json({ status: 'dismissed' })
            : c.json({ message: 'Not found' }, 404)
    );

    // On even while public profiles are off, like the actions below.
    routes.get('/profile-reports', (c) =>
        c.json({ reports: listReportedProfiles(db) })
    );

    for (const [action, run] of [
        ['take-down', takeDownProfile],
        ['remove-username', removeUsername],
    ] as const) {
        routes.post(`/profile-reports/:userId/${action}`, async (c) => {
            const body = await readJsonBody(c);
            const parsed =
                body === INVALID_JSON
                    ? undefined
                    : ProfileActionSchema.safeParse(body);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const userId = c.req.param('userId');
            const status = run(db, { userId, ...parsed.data });
            switch (status) {
                case 'not_found':
                    return c.json({ message: 'Not found' }, 404);
                case 'changed':
                    return c.json(
                        {
                            code: 'USERNAME_CHANGED',
                            message: 'The username has changed since.',
                        },
                        409
                    );
                case 'admin':
                    return c.json(
                        {
                            code: 'ADMIN_ACCOUNT',
                            message: 'Admin accounts cannot be changed here.',
                        },
                        403
                    );
                case 'no_email':
                    return c.json(
                        {
                            code: 'USERNAME_NEEDED',
                            message: 'This account signs in with its username.',
                        },
                        403
                    );
                default:
                    console.log(
                        `Admin ${c.get('userId')} ${status === 'removed' ? 'removed the username' : 'took down the public profile'} of account ${userId}.`
                    );
                    return c.json({ status });
            }
        });
    }

    routes.post('/profile-reports/:userId/dismiss', (c) =>
        dismissProfileReports(db, c.req.param('userId'))
            ? c.json({ status: 'dismissed' })
            : c.json({ message: 'Not found' }, 404)
    );

    // On even while image search is off, so decisions can still be changed.
    routes.get('/image-reports', (c) =>
        c.json({ images: listReportedImages(db) })
    );

    for (const [action, state] of [
        ['hide', 'hidden'],
        ['show', 'allowed'],
    ] as const) {
        routes.post(`/image-reports/:pageId{[0-9]+}/${action}`, (c) =>
            decideReportedImage(db, Number(c.req.param('pageId')), state)
                ? c.json({ status: state })
                : c.json({ message: 'Not found' }, 404)
        );
    }

    routes.post('/users/:userId/hide-sets', (c) => {
        const id = c.req.param('userId');
        const owner = db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.id, id))
            .get();
        if (!owner) return c.json({ message: 'Not found' }, 404);
        const hidden = hideOwnerSets(db, id);
        logHiddenSets(hidden);
        return c.json({ status: 'hidden', count: hidden.length });
    });

    routes.post('/invites', async (c) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) {
            return c.json({ message: 'Invalid JSON' }, 400);
        }
        const parsed = CreateInviteSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ message: 'Invalid invite' }, 400);
        }
        const { days, maxUses } = parsed.data;
        // A blank email field means "anyone".
        const rawEmail = parsed.data.email?.trim() || undefined;
        const email =
            rawEmail === undefined ? undefined : normalizeEmail(rawEmail);
        if (rawEmail !== undefined && email === undefined) {
            return c.json({ message: 'Invalid email' }, 400);
        }
        if (email !== undefined && maxUses !== undefined && maxUses > 1) {
            return c.json(
                { message: 'An invite for one email can be used once' },
                400
            );
        }
        const { invite, token } = createInvite(db, {
            createdBy: c.get('userId'),
            email,
            days,
            maxUses,
        });
        const publicUrl = deps.auth().publicUrl;
        const link = inviteLink(publicUrl, token);
        if (email === undefined) return c.json({ invite, link }, 201);
        const delivery = await mailer.deliver(
            inviteMessage({
                to: email,
                link,
                publicUrl,
                expiresAt: new Date(invite.expiresAt),
            })
        );
        return c.json({ invite, link, delivery }, 201);
    });

    routes.post('/invites/:id/revoke', (c) => {
        const invite = revokeInvite(db, c.req.param('id'));
        if (!invite) return c.json({ message: 'Not found' }, 404);
        return c.json({ invite });
    });

    // Hides an invite's message once the invite is used, revoked or expired;
    // the row itself goes when it expires. A link that can't be read stays.
    const inviteStillUsable = (link: string): boolean => {
        let token: string | null;
        try {
            token = new URL(link).searchParams.get('invite');
        } catch {
            return true;
        }
        return !token || findUsableInvite(db, token) !== undefined;
    };

    routes.get('/outbox', (c) => {
        const messages = mailer
            .listOutbox()
            .filter((m) => m.kind !== 'invite' || inviteStillUsable(m.link));
        return c.json({ smtp: mailer.smtpEnabled, messages });
    });

    return routes;
}
