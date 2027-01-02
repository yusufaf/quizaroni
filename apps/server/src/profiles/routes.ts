import {
    normalizeText,
    PASTA_IDS,
    PROFILE_PINNED_MAX,
    profileAboutProblem,
    SUBJECT_IDS,
} from '@quizaroni/shared-types';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import type { ProfilesMode } from './access';
import { getOwnProfile, saveOwnProfile, turnOffOwnProfile } from './own';

const BODY_LIMIT_BYTES = 16 * 1024;

const ProfileBody = z.strictObject({
    about: z.string().transform(normalizeText),
    favoriteSubject: z.enum(SUBJECT_IDS).nullable(),
    favoritePasta: z.enum(PASTA_IDS).nullable(),
    pinnedSets: z.array(z.string()).max(PROFILE_PINNED_MAX),
});

// The signed-in person's own public profile. What everyone else sees is in
// public/routes.ts.
export function ownProfileRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    profiles: () => ProfilesMode;
}): Hono<SessionEnv> {
    const { db, profiles } = deps;
    const routes = new Hono<SessionEnv>();

    routes.use('*', noStore());
    routes.use('*', requireSession(deps.auth));
    routes.use(
        '*',
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        })
    );

    const own = (c: Context<SessionEnv>) =>
        c.json({ profile: getOwnProfile(db, profiles(), c.get('userId')) });

    const save = async (c: Context<SessionEnv>, turnOn: boolean) => {
        const body = await readJsonBody(c);
        if (body === INVALID_JSON) {
            return c.json({ message: 'Invalid JSON' }, 400);
        }
        const parsed = ProfileBody.safeParse(body);
        if (!parsed.success) {
            return c.json({ message: 'Invalid profile' }, 400);
        }
        const aboutProblem = profileAboutProblem(parsed.data.about);
        if (aboutProblem) {
            return c.json({ message: 'Invalid about text', aboutProblem }, 400);
        }
        const result = saveOwnProfile(
            db,
            profiles(),
            c.get('userId'),
            parsed.data,
            { turnOn }
        );
        return result.status === 'ok'
            ? c.json({ profile: result.profile })
            : c.json(
                  {
                      message: 'Public profile not available',
                      availability: result.availability,
                  },
                  403
              );
    };

    routes.get('/', own);
    routes.put('/', (c) => save(c, false));
    routes.post('/turn-on', (c) => save(c, true));
    routes.post('/turn-off', (c) => {
        turnOffOwnProfile(db, c.get('userId'));
        return own(c);
    });

    return routes;
}
