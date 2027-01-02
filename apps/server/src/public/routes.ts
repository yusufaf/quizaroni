import { type Context, Hono } from 'hono';
import type { Db } from '../db';
import {
    authorProfiles,
    findProfile,
    type ProfilesMode,
} from '../profiles/access';
import { drawAvatar } from '../profiles/avatar';
import { sharedRow } from '../studysets/share-link';
import {
    encodeCursor,
    featuredSummaries,
    filterKey,
    loadIndex,
    paginate,
    parseExploreQuery,
    parseLimit,
    readCursor,
    selectEntries,
    summariesFor,
} from './explore';
import { profileSets, profileSetsKey, toPublicProfile } from './profiles';
import { toPublicStudyset } from './views';

// Anonymous reads. One set opens through sharedRow, by its id while listed or
// by its share link's token; lists go through LISTED. Any other set looks the
// same as a missing one. While publishing is off (QZ_PUBLISH) nothing opens;
// the rows keep their state. Profiles open through findProfile, by the same
// idea: one that is off, taken down or not allowed looks like a missing one.
export function publicRoutes(deps: {
    db: Db;
    publish: boolean;
    profiles: () => ProfilesMode;
}): Hono {
    const { db, profiles } = deps;
    const routes = new Hono();

    routes.use('*', async (c, next) => {
        await next();
        c.header('Cache-Control', 'no-cache');
    });

    routes.get('/publish-status', (c) => c.json({ enabled: deps.publish }));

    routes.get('/studyset/:studysetUUID', (c) => {
        const ref = c.req.param('studysetUUID');
        const row = deps.publish ? sharedRow(db, ref) : undefined;
        if (!row) {
            return c.json(
                { message: 'This study set is private or does not exist.' },
                404
            );
        }
        return c.json({
            message: 'Successfully retrieved public study set',
            studyset: toPublicStudyset(
                row,
                ref,
                authorProfiles(db, profiles(), [row])(row)
            ),
        });
    });

    const noProfile = (c: Context) =>
        c.json({ message: "This profile isn't available." }, 404);

    routes.get('/profiles/:username', (c) => {
        const profile = findProfile(db, profiles(), c.req.param('username'));
        return profile
            ? c.json({ profile: toPublicProfile(db, profile) })
            : noProfile(c);
    });

    routes.get('/profiles/:username/sets', (c) => {
        const profile = findProfile(db, profiles(), c.req.param('username'));
        if (!profile) return noProfile(c);
        const limit = parseLimit(c.req.query('limit'));
        if (!limit.ok) return c.json({ message: limit.message }, 400);
        const cursor = readCursor(
            c.req.query('cursor'),
            profileSetsKey(profile)
        );
        if (!cursor.ok) return c.json({ message: cursor.message }, 400);
        return c.json(
            profileSets(db, profile, {
                after: cursor.after,
                limit: limit.limit,
            })
        );
    });

    routes.get('/profiles/:username/avatar', (c) => {
        const profile = findProfile(db, profiles(), c.req.param('username'));
        if (!profile?.avatarPreset) return noProfile(c);
        return c.body(drawAvatar(profile.userId, profile.avatarPreset), 200, {
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy':
                "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        });
    });

    routes.get('/explore', (c) => {
        const query = parseExploreQuery(c.req.query());
        if (!query.ok) return c.json({ message: query.message }, 400);
        if ('featured' in query) {
            return c.json({
                items: deps.publish
                    ? featuredSummaries(db, query.limit, profiles())
                    : [],
                nextCursor: null,
                featured: true,
            });
        }
        if (!deps.publish) {
            return c.json({ items: [], nextCursor: null, total: 0 });
        }
        const key = filterKey(query.filters);
        const cursor = readCursor(query.cursor, key);
        if (!cursor.ok) return c.json({ message: cursor.message }, 400);
        const { entries, truncated } = loadIndex(db);
        const visible = selectEntries(entries, query.filters);
        const { page, next } = paginate(visible, {
            after: cursor.after,
            limit: query.limit,
        });
        return c.json({
            items: summariesFor(
                db,
                page.map((entry) => entry.studysetUUID),
                { profiles: profiles() }
            ),
            nextCursor: next ? encodeCursor(next, key) : null,
            ...(!truncated && { total: visible.length }),
        });
    });

    return routes;
}
