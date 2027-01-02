import {
    CLIENT_EDITABLE_USER_METADATA_KEYS,
    DEFAULT_ASSIGNMENT_SETTINGS,
    SERVER_MANAGED_USER_METADATA_KEYS,
} from '@quizaroni/shared-types';
import { describe, expect, it } from 'vite-plus/test';
import {
    DEFAULT_NOTIFICATION_PREFERENCES,
    DEFAULT_USER_DATA,
} from 'shared/constants';
import {
    AssignmentStudySettingsSchema,
    AvatarMetadataSchema,
    CardFileMetadataSchema,
    CreateStudysetResponseSchema,
    EditableUserMetadataSchema,
    GetAllStudysetsResponseSchema,
    GetUserResponseSchema,
    ClassMembersResponseSchema,
    ClassResponseSchema,
    ClassesResponseSchema,
    ClassInvitesResponseSchema,
    ClassSetsResponseSchema,
    ClassStudysetResponseSchema,
    CreateClassInviteResponseSchema,
    InvitePreviewResponseSchema,
    JoinClassResponseSchema,
    JoinPreviewResponseSchema,
    TeacherRequestsResponseSchema,
    TeacherStatusResponseSchema,
    UserMetadataSchema,
} from './schemas';

// Logto user ids are 12-character strings, not UUIDs.
const LOGTO_USER_ID = 'a1b2c3d4e5f6';
const NOW = '2026-10-27T05:49:52.225Z';

describe('stored record shapes', () => {
    const set = {
        cards: [],
        categories: [],
        createdAt: NOW,
        description: '',
        labels: [],
        lastViewed: NOW,
        metadata: {
            backgroundColorVisible: false,
            cardCountVisible: true,
            contentOnly: false,
            customLabelTerminology: '',
            customTerminology: '',
            labelTerminology: 'Card',
            notesDrawerInitial: 'open',
            notesDrawerPosition: 'right',
            publiclyViewable: false,
            terminology: 'Term/Definition',
            textColorVisible: false,
        },
        studysetUUID: '5a1e7c3b-2d4f-5e6a-8b9c-0d1e2f3a4b5c',
        title: 'Cell biology',
        updatedAt: NOW,
        username: 'turtles',
        userUUID: LOGTO_USER_ID,
    };

    it('keeps updatedAt on a study set for the Home table', () => {
        const result = GetAllStudysetsResponseSchema.parse({
            studysets: [set],
        });

        expect(result.studysets[0]?.updatedAt).toBe(NOW);

        const malformed = GetAllStudysetsResponseSchema.safeParse({
            studysets: [{ ...set, updatedAt: 1793431632340 }],
        });
        expect(malformed.error?.issues).toBeUndefined();
        expect(malformed.data?.studysets[0]?.updatedAt).toBeUndefined();

        const { updatedAt: _omit, ...withoutUpdatedAt } = set;
        expect(
            GetAllStudysetsResponseSchema.parse({
                studysets: [withoutUpdatedAt],
            }).studysets[0]?.updatedAt
        ).toBeUndefined();
    });

    it('ignores a bad stored notes sort without failing the list', () => {
        const sortedBy = (notesSortBy: string, notesSortDirection: string) => ({
            ...set,
            metadata: { ...set.metadata, notesSortBy, notesSortDirection },
        });
        const result = GetAllStudysetsResponseSchema.safeParse({
            studysets: [sortedBy('newest', 'down'), sortedBy('date', 'desc')],
        });

        expect(result.error?.issues).toBeUndefined();
        expect(
            result.data?.studysets.map(({ metadata }) => [
                metadata.notesSortBy,
                metadata.notesSortDirection,
            ])
        ).toEqual([
            [undefined, undefined],
            ['date', 'desc'],
        ]);
    });

    it('keeps the stored display settings, and drops bad ones without failing the list (#197)', () => {
        const printConfig = {
            layout: 'flashcard',
            includeNotes: false,
            includeFiles: true,
            includeCategories: false,
            showColors: true,
            importantOnly: true,
        };
        const settings = {
            cardIndexVisible: false,
            printConfig,
            viewSetLayout: 'grid',
        };
        const withSettings = (stored: Record<string, unknown>) => ({
            ...set,
            metadata: { ...set.metadata, ...stored },
        });
        const result = GetAllStudysetsResponseSchema.safeParse({
            studysets: [
                withSettings(settings),
                withSettings({
                    cardIndexVisible: null,
                    printConfig: { ...printConfig, layout: null },
                    viewSetLayout: 'table',
                    // A second click on a selected option used to store null.
                    cardCountVisible: null,
                    contentOnly: null,
                    notesDrawerInitial: null,
                    notesDrawerPosition: null,
                }),
            ],
        });

        expect(result.error?.issues).toBeUndefined();
        expect(result.data?.studysets[0]?.metadata).toMatchObject(settings);
        const bad = result.data?.studysets[1]?.metadata;
        expect(bad?.cardIndexVisible).toBeUndefined();
        // Only the bad option goes back to its default.
        expect(bad?.printConfig).toEqual({ ...printConfig, layout: 'list' });
        expect(bad?.viewSetLayout).toBeUndefined();
        expect(bad?.cardCountVisible).toBe(true);
        expect(bad?.contentOnly).toBeUndefined();
        expect(bad?.notesDrawerInitial).toBe('open');
        expect(bad?.notesDrawerPosition).toBe('right');
    });

    it('accepts a Logto user who signed up without a username', () => {
        const result = GetUserResponseSchema.safeParse({
            message: 'ok',
            user: {
                ...DEFAULT_USER_DATA,
                createdAt: NOW,
                email: 'user@example.com',
                userUUID: LOGTO_USER_ID,
                username: null,
            },
        });

        expect(result.error?.issues).toBeUndefined();
    });

    it('accepts a seeded study set as get-all-studysets returns it', () => {
        const result = GetAllStudysetsResponseSchema.safeParse({
            studysets: [
                {
                    cards: [],
                    categories: [],
                    createdAt: NOW,
                    description: '',
                    favorited: false,
                    labels: [],
                    lastViewed: NOW,
                    metadata: {
                        backgroundColorVisible: false,
                        cardCountVisible: true,
                        contentOnly: false,
                        customLabelTerminology: '',
                        customTerminology: '',
                        labelTerminology: 'Card',
                        notesDrawerInitial: 'open',
                        notesDrawerPosition: 'right',
                        publiclyViewable: true,
                        terminology: 'Term/Definition',
                        textColorVisible: false,
                    },
                    publishedAt: NOW,
                    // The seed script derives v5 ids (seedStudysetUUID).
                    studysetUUID: '5a1e7c3b-2d4f-5e6a-8b9c-0d1e2f3a4b5c',
                    subject: 'math',
                    title: 'Cell biology',
                    username: 'turtles',
                    userUUID: LOGTO_USER_ID,
                },
            ],
        });

        expect(result.error?.issues).toBeUndefined();
    });

    // create-studyset stores null when the token has no username (#226).
    it('accepts a study set created by an account without a username', () => {
        const result = CreateStudysetResponseSchema.safeParse({
            message: 'ok',
            studyset: {
                cards: [],
                categories: [],
                createdAt: NOW,
                description: '',
                favorited: false,
                labels: [],
                lastViewed: NOW,
                metadata: {
                    backgroundColorVisible: false,
                    cardCountVisible: true,
                    contentOnly: false,
                    customLabelTerminology: '',
                    customTerminology: '',
                    labelTerminology: 'Card',
                    notesDrawerInitial: 'open',
                    notesDrawerPosition: 'right',
                    publiclyViewable: false,
                    terminology: 'Term/Definition',
                    textColorVisible: false,
                },
                studysetUUID: '11111111-1111-4111-8111-111111111111',
                title: 'Untitled Studyset',
                username: null,
                userUUID: LOGTO_USER_ID,
            },
        });

        expect(result.error?.issues).toBeUndefined();
    });
});

describe('UserMetadataSchema', () => {
    // A key missing here is stripped when the user loads (#207).
    it('covers exactly the shared client-editable and server-managed keys', () => {
        expect(Object.keys(UserMetadataSchema.shape).sort()).toEqual(
            [
                ...CLIENT_EDITABLE_USER_METADATA_KEYS,
                ...SERVER_MANAGED_USER_METADATA_KEYS,
            ].sort()
        );
    });

    it('keeps the haptics and AI settings when a user loads', () => {
        const metadata = {
            ...DEFAULT_USER_DATA.metadata,
            hapticsEnabled: false,
            aiProvider: 'anthropic',
            aiModel: 'some-model',
        };

        const parsed = GetUserResponseSchema.parse({
            message: 'ok',
            user: {
                ...DEFAULT_USER_DATA,
                email: 'user@example.com',
                userUUID: '00000000-0000-4000-8000-000000000000',
                metadata,
            },
        });

        expect(parsed.user.metadata).toMatchObject({
            hapticsEnabled: false,
            aiProvider: 'anthropic',
            aiModel: 'some-model',
        });
    });
});

describe('EditableUserMetadataSchema', () => {
    // Valid values, so only the key itself can be what's rejected.
    it.each([
        [
            'gamification',
            {
                currentStreak: 1,
                longestStreak: 1,
                lastStudyDate: null,
                unlockedAchievementIds: [],
                unlockedAtById: {},
                studiedStudysetUUIDs: [],
                studysetSessionCounts: {},
            },
        ],
        ['customAchievements', []],
        ['notifications', DEFAULT_NOTIFICATION_PREFERENCES],
    ])('rejects %s (#207)', (key, value) => {
        expect(
            UserMetadataSchema.shape[
                key as keyof typeof UserMetadataSchema.shape
            ].safeParse(value).success
        ).toBe(true);
        expect(
            EditableUserMetadataSchema.safeParse({ [key]: value }).success
        ).toBe(false);
    });

    it('accepts a client-editable key', () => {
        expect(
            EditableUserMetadataSchema.safeParse({ defaultTheme: 'light' })
                .success
        ).toBe(true);
    });
});

describe('theme settings', () => {
    it('keeps the theme keys when a user loads', () => {
        const theme = {
            themeMode: 'dark',
            lightTheme: 'quizaroni-light',
            darkTheme: 'quizaroni-dark',
            themeAccents: { 'quizaroni-dark': 'orange' },
        };
        const parsed = GetUserResponseSchema.parse({
            message: 'ok',
            user: {
                ...DEFAULT_USER_DATA,
                email: 'user@example.com',
                userUUID: '00000000-0000-4000-8000-000000000000',
                metadata: { ...DEFAULT_USER_DATA.metadata, ...theme },
            },
        });
        expect(parsed.user.metadata).toMatchObject(theme);
    });

    it('accepts a one-entry themeAccents in the settings editor', () => {
        expect(
            EditableUserMetadataSchema.safeParse({
                themeAccents: { 'quizaroni-light': 'orange' },
            }).success
        ).toBe(true);
    });

    it('rejects a dark id in lightTheme', () => {
        expect(
            UserMetadataSchema.shape.lightTheme.safeParse('quizaroni-dark')
                .success
        ).toBe(false);
        expect(
            EditableUserMetadataSchema.safeParse({
                lightTheme: 'quizaroni-dark',
            }).success
        ).toBe(false);
    });

    it('rejects an unknown themeMode', () => {
        expect(
            EditableUserMetadataSchema.safeParse({ themeMode: 'sepia' }).success
        ).toBe(false);
    });
});

describe('self-host file URLs', () => {
    const file = (signedURL: string) => ({
        association: 'term',
        key: 'k',
        name: 'n',
        signedURL,
        size: 1,
    });
    const id = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

    it('accepts the server path and absolute URLs', () => {
        for (const url of [`/api/files/${id}/${id}`, 'https://x.example/a']) {
            expect(CardFileMetadataSchema.safeParse(file(url)).success).toBe(
                true
            );
        }
    });

    it('rejects other relative paths', () => {
        for (const url of ['api/files/x', '/other/x', '/api/files/a b']) {
            expect(CardFileMetadataSchema.safeParse(file(url)).success).toBe(
                false
            );
        }
    });

    it('keeps a known avatar preset and drops any other', () => {
        const avatar = { type: 'dicebear', value: 'data:image/svg+xml,x' };
        const parse = (preset: unknown) =>
            AvatarMetadataSchema.parse({ ...avatar, preset }).preset;
        expect(parse('lorelei-3')).toBe('lorelei-3');
        expect(parse('lorelei-8')).toBeUndefined();
        expect(parse(3)).toBeUndefined();
        expect(AvatarMetadataSchema.parse(avatar)).toEqual(avatar);
    });

    it('accepts an uploaded avatar path', () => {
        expect(
            AvatarMetadataSchema.safeParse({
                type: 'upload',
                value: `/api/files/avatars/u/${id}`,
            }).success
        ).toBe(true);
    });
});

describe('teacher schemas', () => {
    it('accepts the flag-off status with no other fields', () => {
        expect(TeacherStatusResponseSchema.parse({ enabled: false })).toEqual({
            enabled: false,
        });
    });

    it('needs a policy and status while classrooms are on', () => {
        expect(
            TeacherStatusResponseSchema.safeParse({ enabled: true }).success
        ).toBe(false);
        expect(
            TeacherStatusResponseSchema.parse({
                enabled: true,
                policy: 'self_declared',
                status: 'pending',
            })
        ).toEqual({
            enabled: true,
            policy: 'self_declared',
            status: 'pending',
        });
        expect(
            TeacherStatusResponseSchema.safeParse({
                enabled: true,
                policy: 'anyone',
                status: 'none',
            }).success
        ).toBe(false);
    });

    it('reads a teacher request list', () => {
        const request = {
            userId: 'u2',
            name: 'Bea',
            email: 'bea@example.com',
            requestedAt: NOW,
        };
        expect(
            TeacherRequestsResponseSchema.parse({ requests: [request] })
        ).toEqual({ requests: [request] });
    });
});

describe('class schemas', () => {
    const summary = {
        id: 'c1',
        name: 'Biology',
        role: 'owner',
        memberCount: 2,
    };

    it('reads a class list and rejects an unknown role', () => {
        expect(ClassesResponseSchema.parse({ classes: [summary] })).toEqual({
            classes: [summary],
        });
        expect(
            ClassesResponseSchema.safeParse({
                classes: [{ ...summary, role: 'admin' }],
            }).success
        ).toBe(false);
    });

    it('reads a class with or without its code', () => {
        for (const joinCode of ['ABCDEFGH', null]) {
            expect(
                ClassResponseSchema.parse({
                    class: {
                        ...summary,
                        joinCode,
                        joinCodeEnabled: joinCode === null ? null : true,
                        joinCodeExpiresAt: null,
                    },
                }).class.joinCode
            ).toBe(joinCode);
        }
    });

    it('reads invite links and rejects an owner invite', () => {
        const invite = {
            id: 'i1',
            role: 'co_teacher',
            uses: 0,
            maxUses: 1,
            status: 'active',
            createdAt: '2026-12-01T10:00:00.000Z',
            expiresAt: null,
        };
        expect(
            ClassInvitesResponseSchema.parse({ invites: [invite] }).invites
        ).toEqual([invite]);
        expect(
            CreateClassInviteResponseSchema.parse({ invite, token: 't' }).token
        ).toBe('t');
        expect(
            ClassInvitesResponseSchema.safeParse({
                invites: [{ ...invite, role: 'owner' }],
            }).success
        ).toBe(false);
        expect(
            InvitePreviewResponseSchema.parse({
                class: { name: 'Biology', teacherName: null },
                classId: null,
                role: 'student',
            }).role
        ).toBe('student');
    });

    it('reads members with and without emails', () => {
        const member = {
            userId: 'u1',
            name: 'Bea',
            role: 'student',
            joinedAt: NOW,
        };
        expect(
            ClassMembersResponseSchema.parse({
                members: [
                    member,
                    { ...member, userId: 'u2', email: 'b@x.org' },
                ],
            }).members.map((m) => m.email)
        ).toEqual([undefined, 'b@x.org']);
    });

    it('reads a join preview and a join result', () => {
        const preview = {
            class: { name: 'Biology', teacherName: null },
            classId: null,
        };
        expect(JoinPreviewResponseSchema.parse(preview)).toEqual(preview);
        const joined = { classId: 'c1', name: 'Biology', alreadyMember: false };
        expect(JoinClassResponseSchema.parse(joined)).toEqual(joined);
    });

    it('reads a class set list', () => {
        const sets = {
            sets: [
                {
                    studysetUUID: '5a1e7c3b-2d4f-4e6a-8b9c-0d1e2f3a4b5c',
                    title: 'Cells',
                    description: 'Unit 3',
                    termCount: 4,
                    username: null,
                    updatedAt: NOW,
                    addedAt: NOW,
                    ownedByViewer: true,
                },
            ],
        };
        expect(ClassSetsResponseSchema.parse(sets)).toEqual(sets);
    });

    it('reads a class set in the shape the server sends', () => {
        const id = '5a1e7c3b-2d4f-4e6a-8b9c-0d1e2f3a4b5c';
        const file = 'a0000000-0000-4000-8000-000000000001';
        const studyset = {
            studysetUUID: id,
            userUUID: 'teacher-id',
            username: 'mrs-k',
            title: 'Cells',
            description: '',
            favorited: false,
            cards: [
                {
                    cardUUID: '11111111-2222-4333-8444-555555555555',
                    term: 'Mitochondria',
                    definition: 'Powerhouse',
                    categories: [],
                    important: false,
                    notes: [],
                    files: [
                        {
                            key: `${id}/${file}`,
                            association: 'term',
                            size: 10,
                            name: 'Term image',
                            signedURL: `/api/files/${id}/${file}`,
                        },
                    ],
                },
            ],
            categories: [],
            labels: [],
            metadata: {
                backgroundColorVisible: false,
                cardCountVisible: true,
                contentOnly: false,
                customLabelTerminology: '',
                customTerminology: '',
                labelTerminology: 'Card',
                notesDrawerInitial: 'open',
                notesDrawerPosition: 'right',
                publiclyViewable: false,
                terminology: 'Term/Definition',
                textColorVisible: false,
            },
            lastViewed: NOW,
            createdAt: NOW,
            updatedAt: NOW,
        };
        expect(
            ClassStudysetResponseSchema.parse({ studyset }).studyset.cards[0]
                ?.files[0]?.signedURL
        ).toBe(`/api/files/${id}/${file}`);
    });
});

describe('AssignmentStudySettingsSchema', () => {
    const parseModes = (modes: unknown) =>
        AssignmentStudySettingsSchema.parse({
            ...DEFAULT_ASSIGNMENT_SETTINGS,
            modes,
        }).modes;

    it('drops modes it does not know and keeps the rest', () => {
        expect(parseModes(['matching', 'some-new-mode'])).toEqual(['matching']);
    });

    it('falls back to every mode when none is left', () => {
        expect(parseModes(['some-new-mode'])).toEqual(
            DEFAULT_ASSIGNMENT_SETTINGS.modes
        );
        expect(parseModes('matching')).toEqual(
            DEFAULT_ASSIGNMENT_SETTINGS.modes
        );
    });
});
