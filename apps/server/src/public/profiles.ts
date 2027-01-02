import type { ProfileSetsResponse, PublicProfile } from '@quizaroni/shared-types';
import { and, count, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import type { VisibleProfile } from '../profiles/access';
import { contentOf } from '../profiles/own';
import { LISTED } from '../studysets/gate';
import {
    type CursorPosition,
    encodeCursor,
    loadIndex,
    paginate,
    summariesFor,
} from './explore';

// Built field by field, like toPublicStudyset, so nothing new on the stored
// row can reach a visitor.
export function toPublicProfile(db: Db, profile: VisibleProfile): PublicProfile {
    const { userId, username, avatarPreset, content } = profile;
    const sets = db
        .select({ n: count() })
        .from(studyset)
        .where(and(eq(studyset.ownerId, userId), LISTED))
        .get();
    return {
        username,
        hasAvatar: avatarPreset !== undefined,
        ...contentOf(content),
        setCount: sets?.n ?? 0,
        // Checked again on every read: a set may have left Explore since.
        pinnedSets: summariesFor(db, content.pinnedSets, { ownerId: userId }),
    };
}

// A cursor can be read by whoever gets it, so it names the profile by its
// username, never by the account id.
export const profileSetsKey = (profile: VisibleProfile): string =>
    `profile=${profile.username.toLowerCase()}`;

// The person's other sets on Explore; the trophy case is in the profile.
export function profileSets(
    db: Db,
    profile: VisibleProfile,
    o: { after?: CursorPosition; limit: number }
): ProfileSetsResponse {
    const { userId, content } = profile;
    const { entries, truncated } = loadIndex(db, {
        ownerId: userId,
        except: content.pinnedSets,
    });
    const { page, next } = paginate(entries, o);
    return {
        items: summariesFor(
            db,
            page.map((entry) => entry.studysetUUID),
            { ownerId: userId }
        ),
        nextCursor: next ? encodeCursor(next, profileSetsKey(profile)) : null,
        ...(!truncated && { total: entries.length }),
    };
}
