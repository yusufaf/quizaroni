import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { ProfilesSetting } from '../config';
import type { Db } from '../db';
import {
    instanceSettings,
    provisionedAccount,
    publicProfile,
    teacher,
    user,
    userProfile,
} from '../db/schema';
import { SETTING } from '../settings';
import { addUser, openTestDb, T0 } from '../testing/studysets';
import {
    authorProfiles,
    findProfile,
    profileAvailability,
    profilesMode,
    profilesWarning,
} from './access';

let db: Db;
let close: () => void;

beforeEach(() => {
    ({ db, close } = openTestDb());
});

afterEach(() => close());

const policy = (value: string) =>
    db
        .insert(instanceSettings)
        .values({ key: SETTING.teacherPolicy, value, updatedAt: T0 })
        .run();

describe('what the setting comes down to', () => {
    const on = { publish: true, classes: true };
    test.each([
        ['off', on, 'admin_approved', 'off', undefined],
        ['everyone', on, 'admin_approved', 'everyone', undefined],
        ['everyone', { ...on, classes: false }, 'self_declared', 'everyone', undefined],
        ['everyone', { ...on, publish: false }, 'admin_approved', 'off', 'QZ_PUBLISH'],
        ['teachers', on, 'admin_approved', 'teachers', undefined],
        ['teachers', { ...on, publish: false }, 'admin_approved', 'off', 'QZ_PUBLISH'],
        ['teachers', { ...on, classes: false }, 'admin_approved', 'off', 'QZ_CLASSES'],
        ['teachers', on, 'self_declared', 'off', 'teacher'],
        ['off', { publish: false, classes: false }, 'self_declared', 'off', undefined],
    ] as const)(
        '%s with %p and the policy %s means %s',
        (setting, features, teacherPolicy, mode, warning) => {
            policy(teacherPolicy);
            const o = { setting: setting as ProfilesSetting, ...features };
            expect(profilesMode(db, o)).toBe(mode);
            const text = profilesWarning(db, o);
            if (warning === undefined) expect(text).toBeUndefined();
            else expect(text).toContain(warning);
        }
    );
});

// A person with everything a visible profile needs, in every mode.
function addVisible(id: string, username = id) {
    addUser(db, id, username);
    db.insert(teacher)
        .values({ userId: id, status: 'approved', requestedAt: T0 })
        .run();
    db.insert(publicProfile)
        .values({
            userId: id,
            enabled: true,
            firstEnabledAt: T0,
            about: 'hi',
            pinnedSets: [],
            updatedAt: T0,
        })
        .run();
}

// Each way to lose the page, and what the owner is told. `undefined` means
// nothing stops them from turning it on.
const FORCED_OFF: [string, () => unknown, string | undefined][] = [
    [
        'turned off',
        () => db.update(publicProfile).set({ enabled: false }).run(),
        'ok',
    ],
    [
        'taken down',
        () => db.update(publicProfile).set({ hiddenAt: T0 }).run(),
        'taken_down',
    ],
    [
        'without a username',
        () => db.update(userProfile).set({ username: null }).run(),
        'needs_username',
    ],
    ['banned', () => db.update(user).set({ bannedAt: T0 }).run(), undefined],
    [
        'made by a teacher',
        () =>
            db
                .insert(provisionedAccount)
                .values({ userId: 'ada', createdAt: T0 })
                .run(),
        'made_by_teacher',
    ],
    ['deleted', () => db.delete(user).run(), undefined],
];

const seen = (mode: ProfilesSetting, username = 'ada') => ({
    page: findProfile(db, mode, username)?.userId,
    author: authorProfiles(db, mode, [{ ownerId: 'ada', username }])({
        ownerId: 'ada',
        username,
    }),
});

const VISIBLE = {
    page: 'ada',
    author: { username: 'ada', hasAvatar: false },
};
const NOTHING = { page: undefined, author: undefined };

describe('who can be seen', () => {
    beforeEach(() => addVisible('ada'));

    test('in each mode', () => {
        expect(seen('everyone')).toEqual(VISIBLE);
        expect(seen('teachers')).toEqual(VISIBLE);
        expect(seen('off')).toEqual(NOTHING);
        expect(profileAvailability(db, 'everyone', 'ada')).toBe('ok');
        expect(profileAvailability(db, 'teachers', 'ada')).toBe('ok');
        expect(profileAvailability(db, 'off', 'ada')).toBe('server_off');
    });

    describe.each(['everyone', 'teachers'] as const)('with %s', (mode) => {
        test.each(FORCED_OFF)('not when %s', (_name, change, reason) => {
            expect(seen(mode)).toEqual(VISIBLE);
            change();
            expect(seen(mode)).toEqual(NOTHING);
            if (reason) {
                expect(profileAvailability(db, mode, 'ada')).toBe(
                    reason as 'ok'
                );
            }
        });
    });

    test.each([
        ['never asked', () => db.delete(teacher).run()],
        [
            'still waiting',
            () => db.update(teacher).set({ status: 'pending' }).run(),
        ],
    ])('a teacher who %s only counts where everyone may', (_name, change) => {
        change();
        expect(seen('teachers')).toEqual(NOTHING);
        expect(profileAvailability(db, 'teachers', 'ada')).toBe(
            'teachers_only'
        );
        expect(seen('everyone')).toEqual(VISIBLE);
    });

    test('by username in any case, and by nothing else', () => {
        addUser(db, 'bob', 'bob');
        expect(findProfile(db, 'everyone', 'ADA')?.userId).toBe('ada');
        expect(findProfile(db, 'everyone', 'bob')).toBeUndefined();
        expect(findProfile(db, 'everyone', 'ada_')).toBeUndefined();
        expect(findProfile(db, 'everyone', '%')).toBeUndefined();
        expect(findProfile(db, 'everyone', '')).toBeUndefined();
    });

    test('a reserved name that was there first still shows', () => {
        addVisible('q', 'quizaroni');
        expect(findProfile(db, 'everyone', 'quizaroni')?.userId).toBe('q');
    });
});

describe('authorProfiles', () => {
    test('links only the sets that carry the name of the profile', () => {
        addVisible('ada');
        addUser(db, 'bob', 'bob');
        const authorOf = authorProfiles(db, 'everyone', [
            { ownerId: 'ada', username: 'ada' },
            { ownerId: 'bob', username: 'bob' },
        ]);
        expect(authorOf({ ownerId: 'ada', username: 'ada' })).toBeDefined();
        expect(authorOf({ ownerId: 'bob', username: 'bob' })).toBeUndefined();
        expect(authorOf({ ownerId: 'ada', username: 'old' })).toBeUndefined();
        expect(authorOf({ ownerId: 'ada', username: null })).toBeUndefined();
    });
});

describe('the avatar', () => {
    const avatar = (value: unknown) =>
        db
            .update(userProfile)
            .set({ metadata: { avatar: value } })
            .where(eq(userProfile.userId, 'ada'))
            .run();

    test.each([
        [{ type: 'dicebear', value: 'data:x', preset: 'lorelei-3' }, 'lorelei-3'],
        [{ type: 'dicebear', value: 'data:x' }, undefined],
        [{ type: 'dicebear', value: 'data:x', preset: 'lorelei-8' }, undefined],
        [{ type: 'dicebear', value: 'data:x', preset: 7 }, undefined],
        [{ type: 'dicebear', value: 'data:x', preset: { a: 1 } }, undefined],
        [{ type: 'upload', value: '/api/files/x', preset: 'lorelei-3' }, undefined],
        ['lorelei-3', undefined],
        [null, undefined],
    ])('%p gives %p', (value, preset) => {
        addVisible('ada');
        avatar(value);
        expect(findProfile(db, 'everyone', 'ada')?.avatarPreset).toBe(
            preset as 'lorelei-3' | undefined
        );
        expect(seen('everyone').author?.hasAvatar).toBe(preset !== undefined);
    });
});
