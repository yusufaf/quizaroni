import {
    type AuthorProfile,
    type AvatarPresetId,
    isAvatarPresetId,
    isValidUsername,
    type ProfileAvailability,
} from '@quizaroni/shared-types';
import {
    and,
    eq,
    inArray,
    isNotNull,
    isNull,
    not,
    type SQL,
    sql,
} from 'drizzle-orm';
import type { ProfilesSetting } from '../config';
import type { Db } from '../db';
import {
    provisionedAccount,
    publicProfile,
    teacher,
    user,
    userProfile,
} from '../db/schema';
import { teacherPolicy } from '../teachers/teachers';

type Reader = Pick<Db, 'select'>;

export type ProfileSettings = {
    setting: ProfilesSetting;
    publish: boolean;
    classes: boolean;
};

// Where anyone can make themselves a teacher, "teachers only" would let every
// student in.
export function profilesWarning(
    db: Reader,
    o: ProfileSettings
): string | undefined {
    if (o.setting === 'off') return undefined;
    const why = (reason: string) =>
        `QZ_PROFILES is ${o.setting} but ${reason}, so public profiles stay off.`;
    if (!o.publish) return why('publishing is off (QZ_PUBLISH)');
    if (o.setting === 'everyone') return undefined;
    if (!o.classes) {
        return why('classrooms are off (QZ_CLASSES), so nobody is a teacher');
    }
    return teacherPolicy(db) === 'admin_approved'
        ? undefined
        : why('anyone can become a teacher on this server');
}

/** Who can have a public profile, with the settings it depends on applied. */
export type ProfilesMode = ProfilesSetting;

export const profilesMode = (db: Reader, o: ProfileSettings): ProfilesMode =>
    profilesWarning(db, o) === undefined ? o.setting : 'off';

type Blocker = Exclude<ProfileAvailability, 'ok' | 'server_off'>;

// What keeps someone from having a public profile, in the order they're told.
function blockers(mode: 'teachers' | 'everyone'): [Blocker, SQL][] {
    const list: [Blocker, SQL][] = [
        [
            'made_by_teacher',
            sql`exists (select 1 from ${provisionedAccount} where ${provisionedAccount.userId} = ${user.id})`,
        ],
        ['taken_down', isNotNull(publicProfile.hiddenAt)],
        ['needs_username', isNull(userProfile.username)],
    ];
    if (mode === 'teachers') {
        list.splice(1, 0, [
            'teachers_only',
            sql`not exists (select 1 from ${teacher} where ${teacher.userId} = ${user.id} and ${teacher.status} = 'approved')`,
        ]);
    }
    return list;
}

// The one rule for who has a public profile. Every public read goes through it,
// so a profile that is off, taken down or not allowed looks like a missing one.
const visible = (mode: 'teachers' | 'everyone') =>
    and(
        eq(publicProfile.enabled, true),
        isNull(user.bannedAt),
        ...blockers(mode).map(([, blocked]) => not(blocked))
    );

/** The same rule, for the account itself: what stops it, apart from being off. */
export function profileAvailability(
    db: Reader,
    mode: ProfilesMode,
    userId: string
): ProfileAvailability {
    if (mode === 'off') return 'server_off';
    const cases = blockers(mode).map(
        ([reason, blocked]) => sql`when ${blocked} then ${reason}`
    );
    const row = db
        .select({
            reason: sql<ProfileAvailability>`case ${sql.join(cases, sql` `)} else 'ok' end`,
        })
        .from(user)
        .leftJoin(userProfile, eq(userProfile.userId, user.id))
        .leftJoin(publicProfile, eq(publicProfile.userId, user.id))
        .where(eq(user.id, userId))
        .get();
    // Callers pass the id of a live session, so the user row exists.
    if (!row) throw new Error('User not found');
    return row.reason;
}

// Never the stored picture: a client can put anything in it. An uploaded photo
// has no preset that counts.
const AVATAR_PRESET = sql<unknown>`case when json_extract(${userProfile.metadata}, '$.avatar.type') = 'dicebear' then json_extract(${userProfile.metadata}, '$.avatar.preset') end`;

const presetOf = (value: unknown): AvatarPresetId | undefined =>
    isAvatarPresetId(value) ? value : undefined;

const visibleProfiles = (
    db: Reader,
    mode: 'teachers' | 'everyone',
    where: SQL
) =>
    db
        .select({
            // Never in an answer: classmates get each other's ids next to names.
            userId: user.id,
            username: sql<string>`${userProfile.username}`,
            avatarPreset: AVATAR_PRESET,
            content: publicProfile,
        })
        .from(publicProfile)
        .innerJoin(user, eq(user.id, publicProfile.userId))
        .innerJoin(userProfile, eq(userProfile.userId, publicProfile.userId))
        .where(and(where, visible(mode)))
        .all()
        .map((row) => ({ ...row, avatarPreset: presetOf(row.avatarPreset) }));

export type VisibleProfile = ReturnType<typeof visibleProfiles>[number];

export function findProfile(
    db: Reader,
    mode: ProfilesMode,
    username: string
): VisibleProfile | undefined {
    if (mode === 'off' || !isValidUsername(username)) return undefined;
    return visibleProfiles(
        db,
        mode,
        sql`${userProfile.username} = ${username} COLLATE NOCASE`
    )[0];
}

type Authored = { ownerId: string; username: string | null };

/** Looks up the authors of a page of sets once; the result answers for each. */
export function authorProfiles(
    db: Reader,
    mode: ProfilesMode,
    sets: readonly Authored[]
): (set: Authored) => AuthorProfile | undefined {
    const ids = [...new Set(sets.map((set) => set.ownerId))];
    if (mode === 'off' || ids.length === 0) return () => undefined;
    const byOwner = new Map(
        visibleProfiles(db, mode, inArray(user.id, ids)).map((row) => [
            row.userId,
            {
                username: row.username,
                hasAvatar: row.avatarPreset !== undefined,
            },
        ])
    );
    return (set) => {
        const author = byOwner.get(set.ownerId);
        // An imported set can carry another name than its owner's.
        return author?.username === set.username ? author : undefined;
    };
}
