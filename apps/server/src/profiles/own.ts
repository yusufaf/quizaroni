import {
    isPastaId,
    isSubjectId,
    type OwnPublicProfile,
    type ProfileAvailability,
    type ProfileContent,
} from '@quizaroni/shared-types';
import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db';
import { publicProfile, studyset } from '../db/schema';
import { LISTED } from '../studysets/gate';
import { profileAvailability, type ProfilesMode } from './access';

type Reader = Pick<Db, 'select'>;
type Row = typeof publicProfile.$inferSelect;

export type ProfileWrite = ProfileContent & { pinnedSets: string[] };

const rowOf = (db: Reader, userId: string): Row | undefined =>
    db
        .select()
        .from(publicProfile)
        .where(eq(publicProfile.userId, userId))
        .get();

// A subject or pasta a later version dropped counts as none.
export const contentOf = (
    row: Pick<Row, 'about' | 'favoriteSubject' | 'favoritePasta'> | undefined
): ProfileContent => ({
    about: row?.about ?? '',
    favoriteSubject: isSubjectId(row?.favoriteSubject)
        ? row.favoriteSubject
        : null,
    favoritePasta: isPastaId(row?.favoritePasta) ? row.favoritePasta : null,
});

// The ones of these that are the person's own and on Explore, in their order.
function pinnable(
    db: Reader,
    userId: string,
    ids: readonly string[]
): string[] {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const listed = new Set(
        db
            .select({ id: studyset.studysetUUID })
            .from(studyset)
            .where(
                and(
                    inArray(studyset.studysetUUID, unique),
                    eq(studyset.ownerId, userId),
                    LISTED
                )
            )
            .all()
            .map((row) => row.id)
    );
    return unique.filter((id) => listed.has(id));
}

export function getOwnProfile(
    db: Reader,
    mode: ProfilesMode,
    userId: string
): OwnPublicProfile {
    const row = rowOf(db, userId);
    return {
        ...contentOf(row),
        pinnedSets: pinnable(db, userId, row?.pinnedSets ?? []),
        availability: profileAvailability(db, mode, userId),
        enabled: row?.enabled ?? false,
        everEnabled: row?.firstEnabledAt != null,
    };
}

export type SaveResult =
    | { status: 'ok'; profile: OwnPublicProfile }
    | { status: 'unavailable'; availability: ProfileAvailability };

// Someone who still needs a username, or whose page was taken down, can change
// what it would say. Only `ok` can turn it on.
const CAN_SAVE: ReadonlySet<ProfileAvailability> = new Set([
    'ok',
    'needs_username',
    'taken_down',
]);

// `turnOn` saves and goes public in one step, so what goes public is what was
// on screen.
export function saveOwnProfile(
    db: Db,
    mode: ProfilesMode,
    userId: string,
    input: ProfileWrite,
    o: { turnOn?: boolean; now?: Date } = {}
): SaveResult {
    const now = o.now ?? new Date();
    return db.transaction(
        (tx): SaveResult => {
            const availability = profileAvailability(tx, mode, userId);
            const allowed = o.turnOn
                ? availability === 'ok'
                : CAN_SAVE.has(availability);
            if (!allowed) return { status: 'unavailable', availability };
            const saved = {
                about: input.about,
                favoriteSubject: input.favoriteSubject,
                favoritePasta: input.favoritePasta,
                pinnedSets: pinnable(tx, userId, input.pinnedSets),
                updatedAt: now,
                ...(o.turnOn && {
                    enabled: true,
                    firstEnabledAt: rowOf(tx, userId)?.firstEnabledAt ?? now,
                }),
            };
            tx.insert(publicProfile)
                .values({ userId, ...saved })
                .onConflictDoUpdate({
                    target: publicProfile.userId,
                    set: saved,
                })
                .run();
            return { status: 'ok', profile: getOwnProfile(tx, mode, userId) };
        },
        { behavior: 'immediate' }
    );
}

/** Always works, whatever else has changed since it was turned on. */
export function turnOffOwnProfile(
    db: Db,
    userId: string,
    now = new Date()
): void {
    db.update(publicProfile)
        .set({ enabled: false, updatedAt: now })
        .where(eq(publicProfile.userId, userId))
        .run();
}

export type ProfileExport = ProfileWrite & {
    enabled: boolean;
    updatedAt: string;
};

/** For the account download; undefined if the person never saved one. */
export function exportOwnProfile(
    db: Reader,
    userId: string
): ProfileExport | undefined {
    const row = rowOf(db, userId);
    return (
        row && {
            enabled: row.enabled,
            ...contentOf(row),
            pinnedSets: row.pinnedSets,
            updatedAt: row.updatedAt.toISOString(),
        }
    );
}
