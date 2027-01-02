import { z } from 'zod';
import {
    ASSIGNABLE_STUDY_MODES,
    ASSIGNMENT_MAX_ATTEMPTS_LIMIT,
    ASSIGNMENT_TARGET_ACCURACY_MAX,
    ASSIGNMENT_TARGET_ACCURACY_MIN,
    ASSIGNMENT_TIME_PER_CARD_MAX,
    ASSIGNMENT_TIME_PER_CARD_MIN,
    DEFAULT_ASSIGNMENT_SETTINGS,
    isAvatarPresetId,
    readImageCredit,
    readTextbookCredit,
    readTextbookCredits,
    PROFILE_REPORT_REASONS,
    REPORT_REASONS,
    PASTA_IDS,
    SUBJECT_IDS,
} from '@quizaroni/shared-types';
import type { AvatarPresetId, PublishError } from '@quizaroni/shared-types';
import { SOCIAL_PROVIDERS } from 'shared/auth/session/providers';
import { DEFAULT_PRINT_CONFIG } from 'shared/constants';
import {
    DARK_THEME_IDS,
    LIGHT_THEME_IDS,
    THEME_MODE_PREFS,
} from 'shared/theme/themeIds';

// #region Base Schemas
// Any version: the Explore seed script derives v5 study set ids.
export const UUIDSchema = z.uuid();
// Imported accounts keep their Logto `sub`, a short random string, not a UUID.
export const UserIdSchema = z.string().min(1);
export const TimestampSchema = z.iso.datetime();
// Files are served from /api/files/…; absolute URLs survive in data cached
// before the move off AWS.
export const FileURLSchema = z.union([
    z.url(),
    z.string().regex(/^\/api\/files\/[^?#\s]+$/),
]);
export const SignedURLSchema = FileURLSchema;

// #endregion

// #region Studyset Schemas
// Zod drops keys a schema doesn't list. For cards, notes and files that loses
// data: the next save sends the cards back without the key.
export const NoteSchema = z.object({
    createdAt: TimestampSchema.optional().catch(undefined),
    noteUUID: UUIDSchema,
    text: z.string(),
});

// A credit that can't be read is dropped; the image is still shown.
const ImageCreditSchema = z.unknown().transform(readImageCredit).optional();

// Any string: a type this version doesn't know must not fail the whole set.
const ContentTypeSchema = z.string().optional().catch(undefined);

const TextbookCreditsSchema = z
    .unknown()
    .transform(readTextbookCredits)
    .optional();

export const CardFileMetadataSchema = z.object({
    association: z.enum(['term', 'definition']),
    contentType: ContentTypeSchema,
    credit: ImageCreditSchema,
    key: z.string(),
    name: z.string(),
    signedURL: SignedURLSchema,
    size: z.number(),
    uploadedAt: TimestampSchema.optional().catch(undefined),
});

export const CardSchema = z.object({
    backgroundColor: z.string().optional(),
    cardUUID: UUIDSchema,
    categories: z.array(z.string()),
    definition: z.string(),
    files: z.array(CardFileMetadataSchema),
    important: z.boolean(),
    notes: z.array(NoteSchema),
    term: z.string(),
    textColor: z.string().optional(),
});

const PrintConfigSchema = z.object({
    layout: z
        .enum(['flashcard', 'list', 'grid'])
        .catch(DEFAULT_PRINT_CONFIG.layout),
    includeNotes: z.boolean().catch(DEFAULT_PRINT_CONFIG.includeNotes),
    includeFiles: z.boolean().catch(DEFAULT_PRINT_CONFIG.includeFiles),
    includeCategories: z
        .boolean()
        .catch(DEFAULT_PRINT_CONFIG.includeCategories),
    showColors: z.boolean().catch(DEFAULT_PRINT_CONFIG.showColors),
    importantOnly: z.boolean().catch(DEFAULT_PRINT_CONFIG.importantOnly),
});

// zod drops keys the schema doesn't list, so every setting needs an entry
// here to survive a load (#197). The server stores settings unchecked, and
// the settings toggles used to save null, so a bad one falls back rather than
// failing the whole list.
// Missing from an older server's answers.
const SetLanguagesSchema = z
    .object({
        termLanguage: z.string().optional(),
        definitionLanguage: z.string().optional(),
    })
    .optional()
    .catch(undefined);

export const StudysetMetadataSchema = z.object({
    backgroundColorVisible: z.boolean(),
    cardCountVisible: z.boolean().optional().catch(true),
    cardIndexVisible: z.boolean().optional().catch(undefined),
    contentOnly: z.boolean().optional().catch(undefined),
    customLabelTerminology: z.string(),
    customTerminology: z.string(),
    definitionLanguage: z.string().optional().catch(undefined),
    labelTerminology: z.string(),
    notesDrawerInitial: z.string().catch('open'),
    notesDrawerPosition: z.enum(['left', 'right']).catch('right'),
    notesSortBy: z
        .enum(['alphabetical', 'date', 'cardOrder'])
        .optional()
        .catch(undefined),
    notesSortDirection: z.enum(['asc', 'desc']).optional().catch(undefined),
    printConfig: PrintConfigSchema.optional().catch(undefined),
    publiclyViewable: z.boolean(),
    termLanguage: z.string().optional().catch(undefined),
    terminology: z.string(),
    textColorVisible: z.boolean(),
    textbook: z
        .object({ slug: z.string(), chapter: z.number() })
        .optional()
        .catch(undefined),
    viewSetLayout: z.enum(['list', 'grid']).optional().catch(undefined),
});

export const StudysetSchema = z.object({
    cards: z.array(CardSchema),
    categories: z.array(z.string()),
    createdAt: TimestampSchema,
    credits: TextbookCreditsSchema,
    description: z.string(),
    favorited: z.boolean().optional(),
    labels: z.array(z.string()),
    lastViewed: TimestampSchema,
    metadata: StudysetMetadataSchema,
    publishedAt: TimestampSchema.optional(),
    revision: z.number().int().optional(),
    shareToken: z.string().optional().catch(undefined),
    studysetUUID: UUIDSchema,
    subject: z.enum(SUBJECT_IDS).optional(),
    title: z.string(),
    // Kept so the Home table's "Last updated" column has a value; zod drops
    // keys the schema doesn't list. A malformed value is dropped rather than
    // failing the whole list.
    updatedAt: TimestampSchema.optional().catch(undefined),
    // Null when the creator's Logto account has no username (#226).
    username: z.string().nullable(),
    userUUID: UserIdSchema,
});

// #endregion

// #region User Schemas
export const NamedColorSchema = z.object({
    color: z.string(),
    name: z.string(),
});

export const AvatarMetadataSchema = z.object({
    type: z.enum(['dicebear', 'upload']),
    value: FileURLSchema,
    preset: z
        .custom<AvatarPresetId>(isAvatarPresetId)
        .optional()
        .catch(undefined),
});

export const EmailNotificationSettingsSchema = z.object({
    enabled: z.boolean(),
    studyReminders: z.boolean(),
    streakAlerts: z.boolean(),
    weeklyDigest: z.boolean(),
    inactivityNudges: z.boolean(),
    digestDay: z.number().min(0).max(6).optional(),
});

export const QuietHoursSettingsSchema = z.object({
    enabled: z.boolean(),
    start: z.string(),
    end: z.string(),
    timezone: z.string(),
});

export const StudysetNotificationPrefsSchema = z.object({
    studysetUUID: UUIDSchema,
    enabled: z.boolean(),
    reminderTime: z.string().optional(),
    reminderDays: z.array(z.number().min(0).max(6)).optional(),
});

export const NotificationPreferencesSchema = z.object({
    enabled: z.boolean(),
    mode: z.enum(['calm', 'regular', 'power-user', 'custom']),
    email: EmailNotificationSettingsSchema,
    quietHours: QuietHoursSettingsSchema,
    snoozeUntil: z.string().optional(),
    studysetPrefs: z.array(StudysetNotificationPrefsSchema),
});

export const GamificationStateSchema = z.object({
    currentStreak: z.number(),
    longestStreak: z.number(),
    lastStudyDate: z.string().nullable(),
    unlockedAchievementIds: z.array(z.string()),
    unlockedAtById: z.record(z.string(), z.string()),
    studiedStudysetUUIDs: z.array(UUIDSchema),
    studysetSessionCounts: z.record(z.string(), z.number()),
});

export const CustomAchievementSchema = z.object({
    id: z.string(),
    title: z.string(),
    description: z.string(),
    icon: z.string(),
    metric: z.enum([
        'daily_streak',
        'total_sessions',
        'total_cards',
        'session_streak',
        'perfect_session',
        'studyset_sessions',
    ]),
    threshold: z.number(),
    studysetUUID: UUIDSchema.optional(),
    createdAt: TimestampSchema,
    unlockedAt: TimestampSchema.optional(),
});

export const UserMetadataSchema = z.object({
    aiModel: z.string().optional(),
    aiProvider: z.enum(['openai', 'anthropic', 'google']).optional(),
    avatar: AvatarMetadataSchema.optional(),
    confirmDestructiveActions: z.boolean().optional(),
    darkTheme: z.enum(DARK_THEME_IDS).optional(),
    defaultDownloadFormat: z.enum(['TXT', 'JSON', 'CSV', 'MD']),
    // Deprecated: never read; kept so old JSON backups still import.
    defaultTheme: z.enum(['light', 'dark']),
    density: z.enum(['compact', 'standard', 'comfortable']).optional(),
    fontSizeScale: z.number().min(0.75).max(1.5).optional(),
    hapticsEnabled: z.boolean().optional(),
    homeView: z.enum(['table', 'grid', 'html', 'folders']),
    lightTheme: z.enum(LIGHT_THEME_IDS).optional(),
    namedColors: z.array(NamedColorSchema),
    notifications: NotificationPreferencesSchema.optional(),
    gamification: GamificationStateSchema.optional(),
    customAchievements: z.array(CustomAchievementSchema).optional(),
    preferredDateFormat: z.enum(['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY']),
    preferredTimeFormat: z.enum(['12h', '24h']).optional(),
    showSeconds: z.boolean().optional(),
    themeAccents: z.record(z.string().max(64), z.string().max(64)).optional(),
    themeMode: z.enum(THEME_MODE_PREFS).optional(),
    ttsVoice: z.string().optional(),
    visibleColumns: z.record(z.string(), z.boolean()).optional(),
});

// Strict schema for the JSON settings editor — rejects unknown keys. The
// server-managed keys are left out so the editor can't revert them (#207).
export const EditableUserMetadataSchema = UserMetadataSchema.omit({
    avatar: true,
    namedColors: true,
    notifications: true,
    gamification: true,
    customAchievements: true,
})
    .partial()
    .strict();

export const UserSchema = z.object({
    createdAt: TimestampSchema,
    email: z.email(),
    labels: z.array(z.string()),
    metadata: UserMetadataSchema,
    // Null for a Logto account created without a username.
    username: z.string().nullable(),
    userUUID: UserIdSchema,
});

// #endregion

// #region API Request/Response Schemas

// Base
export const BaseResponseSchema = z.object({
    message: z.string(),
});

export const StudysetUUIDPayloadSchema = z.object({
    studysetUUID: UUIDSchema,
});

// Studysets
export const GetAllStudysetsResponseSchema = z.object({
    studysets: z.array(StudysetSchema),
});

export const GetStudysetRequestSchema = StudysetUUIDPayloadSchema;

export const GetStudysetResponseSchema = z.object({
    studyset: StudysetSchema,
});

export const CreateStudysetResponseSchema = z.object({
    studyset: StudysetSchema,
});

// Public (unauthenticated) read of a shared set. An explicit allowlist that
// mirrors `toPublicStudyset` in `apps/server/src/public/views.ts`; the
// owner's private fields and storage keys are never sent.
export const PublicCardFileSchema = z.object({
    association: z.enum(['term', 'definition']),
    contentType: ContentTypeSchema,
    credit: ImageCreditSchema,
    signedURL: SignedURLSchema,
});

export const PublicCardSchema = z.object({
    term: z.string(),
    definition: z.string(),
    files: z.array(PublicCardFileSchema),
});

// Only on sets whose author has a public profile.
const AuthorProfileSchema = z.object({
    username: z.string(),
    hasAvatar: z.boolean(),
});

export const PublicStudysetSchema = z.object({
    title: z.string(),
    description: z.string(),
    username: z.string().nullable(),
    authorProfile: AuthorProfileSchema.optional(),
    subject: z.string().nullable(),
    publishedAt: TimestampSchema.nullable(),
    updatedAt: TimestampSchema.nullable(),
    credits: TextbookCreditsSchema,
    languages: SetLanguagesSchema,
    cards: z.array(PublicCardSchema),
});

export const GetPublicStudysetResponseSchema = z.object({
    message: z.string().optional(),
    studyset: PublicStudysetSchema,
});

// Community feed (#135). Mirrors `toSummary` in
// `apps/server/src/public/views.ts`: text-only previews, no file data.
// `subject` is a plain string so a retired id doesn't fail validation.
export const ExploreSetSummarySchema = z.object({
    studysetUUID: z.string(),
    title: z.string(),
    description: z.string(),
    subject: z.string(),
    termCount: z.number(),
    previews: z.array(z.object({ term: z.string(), definition: z.string() })),
    username: z.string().nullable(),
    authorProfile: AuthorProfileSchema.optional(),
    publishedAt: z.string(),
    updatedAt: z.string().nullable(),
    credits: TextbookCreditsSchema,
    languages: SetLanguagesSchema,
});

export const ExploreFeedResponseSchema = z.object({
    items: z.array(ExploreSetSummarySchema),
    nextCursor: z.string().nullable(),
    total: z.number().optional(),
    featured: z.literal(true).optional(),
});

// A subject or pasta this version doesn't know counts as none.
const ProfileContentSchema = z.object({
    about: z.string(),
    favoriteSubject: z.enum(SUBJECT_IDS).nullable().catch(null),
    favoritePasta: z.enum(PASTA_IDS).nullable().catch(null),
});

export const PublicProfileResponseSchema = z.object({
    profile: ProfileContentSchema.extend({
        username: z.string(),
        hasAvatar: z.boolean(),
        setCount: z.number(),
        pinnedSets: z.array(ExploreSetSummarySchema),
    }),
});

export const ProfileSetsResponseSchema = z.object({
    items: z.array(ExploreSetSummarySchema),
    nextCursor: z.string().nullable(),
    total: z.number().optional(),
});

export const OwnPublicProfileResponseSchema = z.object({
    profile: ProfileContentSchema.extend({
        availability: z.enum([
            'ok',
            'server_off',
            'made_by_teacher',
            'teachers_only',
            'taken_down',
            'needs_username',
        ]),
        enabled: z.boolean(),
        everEnabled: z.boolean(),
        pinnedSets: z.array(z.string()),
    }),
});

export const DeleteStudysetRequestSchema = StudysetUUIDPayloadSchema;

export const BatchDeleteStudysetsRequestSchema = z.object({
    studysetUUIDs: z.array(UUIDSchema),
});

export const BatchDeleteStudysetsResponseSchema = BaseResponseSchema;

export const DuplicateStudysetRequestSchema = StudysetUUIDPayloadSchema;

export const BatchDuplicateStudysetsRequestSchema = z.object({
    studysetUUIDs: z.array(UUIDSchema),
});

export const BatchDuplicateStudysetsResponseSchema = BaseResponseSchema;

export const UpdatesSchema = z.record(z.string(), z.any());

export const UpdateStudysetRequestSchema = z.object({
    isMetadataUpdate: z.boolean().optional(),
    studysetUUID: UUIDSchema,
    updates: UpdatesSchema,
});

const PublishErrorSchema = z.discriminatedUnion('code', [
    z.object({ code: z.literal('invalidSubject') }),
    z.object({
        code: z.literal('notEnoughCards'),
        required: z.number(),
        actual: z.number(),
    }),
    z.object({ code: z.literal('hidden') }),
    z.object({ code: z.literal('licenseConflict') }),
    z.object({ code: z.literal('tooManyPublished'), max: z.number() }),
    z.object({ code: z.literal('publishRateLimited') }),
]) satisfies z.ZodType<PublishError>;

// The reverse of the `satisfies`: a PublishError the schema can't parse
// (a new code, say) fails to compile instead of failing validation, which
// logs an error on every save that carries it.
type _PublishErrorSchemaCovers<
    T extends z.infer<typeof PublishErrorSchema> = PublishError,
> = T;

const StudysetResponseSchema = BaseResponseSchema.extend({
    studyset: StudysetSchema,
});

export const UpdateStudysetResponseSchema = StudysetResponseSchema.extend({
    unpublished: z.object({ errors: z.array(PublishErrorSchema) }).optional(),
    // The save added licenses that can't be combined, so the share link is off.
    linkTurnedOff: z.literal(true).optional(),
});

export const PublishStudysetResponseSchema = StudysetResponseSchema;

/** The 409 body when a set can't be deleted because a class assigns it. */
export const AssignedStudysetsErrorSchema = z.object({
    code: z.literal('STUDYSET_ASSIGNED'),
    studysets: z
        .array(
            z.object({
                studysetUUID: z.string(),
                title: z.string(),
                classes: z.array(
                    z.object({ id: z.string(), name: z.string() })
                ),
            })
        )
        .min(1),
});

// Notes
export const CreateNoteRequestSchema = StudysetUUIDPayloadSchema.extend({
    cardUUID: UUIDSchema,
});

export const CreateNoteResponseSchema = StudysetResponseSchema.extend({
    noteUUID: z.string(),
});

/** What editing or deleting a note answers with. */
export const SaveNoteResponseSchema = StudysetResponseSchema;

export const DeleteNoteRequestSchema = StudysetUUIDPayloadSchema.extend({
    cardUUID: UUIDSchema,
    noteUUID: UUIDSchema,
});

export const EditNoteRequestSchema = StudysetUUIDPayloadSchema.extend({
    cardUUID: UUIDSchema,
    noteUUID: UUIDSchema,
    text: z.string(),
});

// Labels
export const CreateLabelRequestSchema = z.object({
    label: z.string(),
    studysetUUID: UUIDSchema.optional(),
    updateStudysetLabel: z.boolean().optional(),
});

export const DeleteLabelRequestSchema = z.object({
    labelsToDelete: z.array(z.string()),
});

export const EditLabelRequestSchema = z.object({
    index: z.number(),
    oldLabel: z.string(),
    newLabel: z.string(),
});

export const ChangeLabelRequestSchema = z.object({
    newLabel: z.string(), // deprecated
    studysetUUID: UUIDSchema,
});

export const UpdateStudysetLabelsRequestSchema = z.object({
    labels: z.array(z.string()),
    studysetUUID: UUIDSchema,
});

export const BatchUpdateStudysetLabelsRequestSchema = z.object({
    studysetUpdates: z.array(z.tuple([UUIDSchema, z.array(z.string())])),
});

// Users
export const GetUserResponseSchema = z.object({
    user: UserSchema,
});

export const UpdateUserMetadataRequestSchema = z.object({
    updates: UpdatesSchema,
});

export const DownloadUserDataRequestSchema = z.object({
    includeStudysets: z.boolean(),
});

export const UpdateGamificationRequestSchema = z.object({
    gamification: GamificationStateSchema,
    customAchievements: z.array(CustomAchievementSchema),
});

export const UpdateGamificationResponseSchema = z.object({
    message: z.string(),
    gamification: GamificationStateSchema,
    customAchievements: z.array(CustomAchievementSchema),
});

// Files
export const PartSchema = z.object({
    ETag: z.string(),
    PartNumber: z.number(),
});

export const FileMetadataSchema = z.object({
    key: z.string(),
    name: z.string(),
    signedURL: SignedURLSchema,
    size: z.number(),
});

export const InitiateMultipartUploadRequestSchema = z.object({
    contentType: z.string(),
    fileName: z.string(),
    studysetUUID: UUIDSchema.optional(),
});

export const InitiateMultipartUploadResponseSchema = z.object({
    key: z.string(),
    uploadId: z.string().optional(),
});

export const GetMultipartSignedUploadUrlsRequestSchema = z.object({
    key: z.string(),
    numParts: z.number(),
    uploadId: z.string(),
});

export const GetMultipartSignedUploadUrlsResponseSchema = z.object({
    signedURLs: z.record(z.string(), z.string()),
});

export const CompleteMultipartUploadRequestSchema = z.object({
    association: z.enum(['term', 'definition']).optional(),
    cardUUID: UUIDSchema.optional(),
    fileName: z.string().optional(),
    key: z.string(),
    parts: z.array(PartSchema),
    studysetUUID: UUIDSchema.optional(),
    uploadId: z.string(),
});

export const UploadProfilePictureRequestSchema = z.object({
    imageData: z.string(),
    fileName: z.string(),
    contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
});

export const UploadProfilePictureResponseSchema = z.object({
    message: z.string(),
    url: FileURLSchema,
});

// `user` isn't validated: ['user'] is refetched after a rename.
export const UpdateUsernameResponseSchema = BaseResponseSchema.extend({
    studysetsUpdated: z.number(),
    studysetsFailed: z.number(),
    studysetsRenameComplete: z.boolean(),
});

// #endregion

// #region Self-host admin Schemas
export const InviteSchema = z.object({
    id: z.string(),
    email: z.string().nullable(),
    maxUses: z.number().int(),
    uses: z.number().int(),
    status: z.enum(['active', 'used', 'expired', 'revoked']),
    createdAt: TimestampSchema,
    expiresAt: TimestampSchema,
    revokedAt: TimestampSchema.nullable(),
});

export const DeliverySchema = z.enum(['sent', 'outbox', 'failed']);

export const ListInvitesResponseSchema = z.object({
    invites: z.array(InviteSchema),
});

export const CreateInviteResponseSchema = z.object({
    invite: InviteSchema,
    link: z.string(),
    delivery: DeliverySchema.optional(),
});

export const RevokeInviteResponseSchema = z.object({ invite: InviteSchema });

export const OutboxMessageSchema = z.object({
    id: z.string(),
    kind: z.enum(['password_reset', 'invite']),
    to: z.string(),
    subject: z.string(),
    link: z.string(),
    delivery: z.enum(['outbox', 'failed']),
    createdAt: TimestampSchema,
    expiresAt: TimestampSchema,
});

export const OutboxResponseSchema = z.object({
    smtp: z.boolean(),
    messages: z.array(OutboxMessageSchema),
});

// #endregion

// #region Self-host teacher Schemas
export const TeacherStatusSchema = z.enum(['none', 'pending', 'approved']);

// `enabled: false` while the instance's classrooms flag is off.
export const TeacherStatusResponseSchema = z.discriminatedUnion('enabled', [
    z.object({ enabled: z.literal(false) }),
    z.object({
        enabled: z.literal(true),
        // Optional so a newer web app tolerates an older server.
        stream: z.boolean().optional(),
        leaderboards: z.boolean().optional(),
        policy: z.enum(['admin_approved', 'self_declared']),
        status: TeacherStatusSchema,
        createdByTeacher: z.boolean().optional(),
    }),
]);

export const TeacherRequestResponseSchema = z.object({
    status: TeacherStatusSchema,
});

export const TeacherRequestsResponseSchema = z.object({
    requests: z.array(
        z.object({
            userId: z.string(),
            name: z.string(),
            email: z.string(),
            requestedAt: TimestampSchema,
        })
    ),
});

export const TeacherDecisionResponseSchema = z.object({
    status: TeacherStatusSchema,
});

export const ClassRoleSchema = z.enum(['owner', 'co_teacher', 'student']);

export const ClassSummarySchema = z.object({
    id: z.string(),
    name: z.string(),
    role: ClassRoleSchema,
    memberCount: z.number().int(),
});

export const ClassesResponseSchema = z.object({
    classes: z.array(ClassSummarySchema),
});

// The code and its settings are null for students; only the class's
// teachers get them.
export const ClassResponseSchema = z.object({
    class: ClassSummarySchema.extend({
        joinCode: z.string().nullable(),
        joinCodeEnabled: z.boolean().nullable(),
        joinCodeExpiresAt: TimestampSchema.nullable(),
        // Only while the instance has leaderboards on.
        leaderboard: z
            .object({ enabled: z.boolean(), joined: z.boolean() })
            .optional(),
    }),
});

export const LeaderboardResponseSchema = z.object({
    leaderboard: z.object({
        enabled: z.boolean(),
        joined: z.boolean(),
        participants: z.number().int(),
        top: z.array(
            z.object({
                place: z.number().int(),
                name: z.string(),
                value: z.number(),
                isYou: z.boolean(),
            })
        ),
        tied: z
            .object({
                place: z.number().int(),
                count: z.number().int(),
                value: z.number(),
            })
            .nullable(),
        you: z
            .object({
                place: z.number().int(),
                value: z.number(),
                listed: z.boolean(),
            })
            .nullable(),
    }),
});

export const ClassInviteRoleSchema = z.enum(['student', 'co_teacher']);

export const ClassInviteSchema = z.object({
    id: z.string(),
    role: ClassInviteRoleSchema,
    uses: z.number().int(),
    maxUses: z.number().int().nullable(),
    status: z.enum(['active', 'expired', 'used_up']),
    createdAt: TimestampSchema,
    expiresAt: TimestampSchema.nullable(),
});

export const ClassInvitesResponseSchema = z.object({
    invites: z.array(ClassInviteSchema),
});

// The token comes back once, at creation.
export const CreateClassInviteResponseSchema = z.object({
    invite: ClassInviteSchema,
    token: z.string(),
});

// `email` and `username` are present only in a teacher's view of the class;
// a teacher-created account has a username but no email.
export const ClassMemberSchema = z.object({
    userId: z.string(),
    name: z.string(),
    role: ClassRoleSchema,
    joinedAt: z.string(),
    email: z.string().optional(),
    username: z.string().nullable().optional(),
});

// The temporary passwords come back once, at creation (#275).
export const CreatedStudentsResponseSchema = z.object({
    students: z.array(
        z.object({
            userId: z.string(),
            name: z.string(),
            username: z.string(),
            password: z.string(),
        })
    ),
});

export const BulkStudentErrorsSchema = z.object({
    message: z.string(),
    errors: z.array(
        z.object({
            row: z.number(),
            field: z.enum(['name', 'username']),
            reason: z.enum(['invalid', 'duplicate', 'taken']),
        })
    ),
});

export const ClassMembersResponseSchema = z.object({
    members: z.array(ClassMemberSchema),
});

// `classId` is set only when the caller is already a member.
export const JoinPreviewResponseSchema = z.object({
    class: z.object({ name: z.string(), teacherName: z.string().nullable() }),
    classId: z.string().nullable(),
});

// `classId` is set only when using the invite would change nothing, so a
// student opening a co-teacher invite can still accept it.
export const InvitePreviewResponseSchema = JoinPreviewResponseSchema.extend({
    role: ClassInviteRoleSchema,
});

export const JoinClassResponseSchema = z.object({
    classId: z.string(),
    name: z.string(),
    alreadyMember: z.boolean(),
});

export const ClassSetSummarySchema = z.object({
    studysetUUID: UUIDSchema,
    title: z.string(),
    description: z.string(),
    termCount: z.number().int(),
    username: z.string().nullable(),
    updatedAt: TimestampSchema,
    addedAt: TimestampSchema,
    ownedByViewer: z.boolean(),
});

export const ClassSetsResponseSchema = z.object({
    sets: z.array(ClassSetSummarySchema),
});

const nullableInt = (min: number, max: number) =>
    z.number().int().min(min).max(max).nullable();

// Each field falls back on its own, so one bad field never drops the rest.
// Modes this client doesn't know are dropped, as the server does, so a newer
// server's mode can't widen the teacher's list to every mode.
const knownModes = (value: unknown) =>
    Array.isArray(value)
        ? value.filter((mode) =>
              (ASSIGNABLE_STUDY_MODES as readonly unknown[]).includes(mode)
          )
        : value;

export const AssignmentStudySettingsSchema = z.object({
    modes: z
        .preprocess(knownModes, z.array(z.enum(ASSIGNABLE_STUDY_MODES)).min(1))
        .catch([...DEFAULT_ASSIGNMENT_SETTINGS.modes]),
    shuffle: z.boolean().catch(DEFAULT_ASSIGNMENT_SETTINGS.shuffle),
    timePerCard: nullableInt(
        ASSIGNMENT_TIME_PER_CARD_MIN,
        ASSIGNMENT_TIME_PER_CARD_MAX
    ).catch(DEFAULT_ASSIGNMENT_SETTINGS.timePerCard),
    maxAttempts: nullableInt(1, ASSIGNMENT_MAX_ATTEMPTS_LIMIT).catch(
        DEFAULT_ASSIGNMENT_SETTINGS.maxAttempts
    ),
    hideResults: z.boolean().catch(DEFAULT_ASSIGNMENT_SETTINGS.hideResults),
    targetAccuracy: nullableInt(
        ASSIGNMENT_TARGET_ACCURACY_MIN,
        ASSIGNMENT_TARGET_ACCURACY_MAX
    ).catch(DEFAULT_ASSIGNMENT_SETTINGS.targetAccuracy),
});

export const AssignmentDefaultsResponseSchema = z.object({
    defaults: AssignmentStudySettingsSchema,
});

export const ClassAssignmentSchema = z.object({
    id: z.string(),
    classId: z.string(),
    className: z.string(),
    studysetUUID: UUIDSchema,
    setTitle: z.string(),
    title: z.string(),
    dueAt: TimestampSchema.nullable(),
    createdAt: TimestampSchema,
    createdByViewer: z.boolean(),
    // Defaults so a cached response from before #278 still parses.
    completedByViewer: z.boolean().default(false),
    // Defaults so a server from before #280 still parses, as unrestricted.
    settings: AssignmentStudySettingsSchema.default(() => ({
        ...DEFAULT_ASSIGNMENT_SETTINGS,
        modes: [...DEFAULT_ASSIGNMENT_SETTINGS.modes],
    })),
    attemptsByViewer: z.number().int().min(0).default(0),
    // Defaults so a server from before #619 still parses.
    visibleToStudents: z.boolean().default(true),
});

export const StudyAssignmentResponseSchema = z.object({
    assignment: ClassAssignmentSchema,
    attemptSessionIds: z.array(z.string()).default([]),
});

// The defaults below let a server one release behind still parse.
export const StudentProgressSchema = z.object({
    userId: z.string(),
    name: z.string(),
    email: z.string().default(''),
    status: z.enum(['not_started', 'in_progress', 'completed']),
    bestAccuracy: z.number().nullable(),
    timeSpentSeconds: z.number(),
    late: z.boolean(),
    completedAt: TimestampSchema.nullable(),
    lastActivityAt: TimestampSchema.nullable(),
});

export const MissedCardSchema = z.object({
    cardUUID: z.string(),
    prompt: z.string(),
    deleted: z.boolean(),
    missedBy: z.number(),
    misses: z.number(),
    answers: z.number(),
});

export const AssignmentProgressResponseSchema = z.object({
    assignment: ClassAssignmentSchema,
    students: z.array(StudentProgressSchema),
    missedCards: z.array(MissedCardSchema).default([]),
});

const AnswerRowResultsSchema = z.object({
    accepted: z.array(z.string()),
    rejected: z.array(
        z.object({
            id: z.string(),
            reason: z
                .enum([
                    'invalid',
                    'wrong_user',
                    'no_assignment',
                    'not_student',
                    'set_mismatch',
                    'unknown_session',
                    'too_many',
                    'max_attempts',
                ])
                // A reason this client doesn't know must not wedge the queue.
                .catch('invalid'),
        })
    ),
});

export const AnswerBatchResultSchema = z.object({
    sessions: AnswerRowResultsSchema,
    attempts: AnswerRowResultsSchema,
});

// Study that counts on class leaderboards.
export const ActivityScopeSchema = z.object({
    sets: z.array(
        z.object({ studysetUUID: z.string(), joinedAt: TimestampSchema })
    ),
    now: TimestampSchema,
});

export const ActivityBatchResultSchema = z.object({
    results: z.array(z.enum(['stored', 'ignored', 'invalid'])),
});

// Card review history sync (#289).
export const CardProgressWireSchema = z.object({
    cardUUID: z.string(),
    studysetUUID: z.string(),
    lastStudied: TimestampSchema,
    nextReview: TimestampSchema,
    stability: z.number(),
    difficulty: z.number(),
    state: z.enum(['New', 'Learning', 'Review', 'Relearning']),
    reps: z.number().int(),
    lapses: z.number().int(),
    scheduledDays: z.number().int(),
    learningSteps: z.number().int(),
    masteryLevel: z.enum(['new', 'learning', 'review', 'mastered']),
});

export const CardProgressPushResultSchema = z.object({
    newer: z.array(CardProgressWireSchema),
    rejected: z.array(
        z.object({
            kind: z.enum(['row', 'reset']),
            id: z.string(),
            reason: z.enum(['invalid', 'too_many', 'reset']),
        })
    ),
});

export const CardProgressChangesSchema = z.object({
    rows: z.array(CardProgressWireSchema.extend({ seq: z.number().int() })),
    resets: z.array(
        z.object({
            studysetUUID: z.string(),
            resetAt: TimestampSchema,
            seq: z.number().int(),
        })
    ),
    next: z.number().int(),
    more: z.boolean(),
    latest: z.number().int(),
});

export const ClassAssignmentsResponseSchema = z.object({
    assignments: z.array(ClassAssignmentSchema),
});

export const ClassAssignmentResponseSchema = z.object({
    assignment: ClassAssignmentSchema,
});

// A class member's read-only view of a teacher's set.
export const ClassStudysetResponseSchema = z.object({
    studyset: StudysetSchema,
});

// Class stream (#281).
export const StreamPolicySchema = z.enum([
    'all',
    'comment_only',
    'teacher_only',
]);

export const StreamCommentSchema = z.object({
    id: z.number().int(),
    authorId: z.string(),
    authorName: z.string(),
    // Null once the author has left the class.
    authorRole: ClassRoleSchema.nullable(),
    body: z.string(),
    createdAt: TimestampSchema,
});

export const StreamPostSchema = StreamCommentSchema.extend({
    kind: z.enum(['announcement', 'post']),
    pinnedAt: TimestampSchema.nullable(),
    comments: z.array(StreamCommentSchema),
});

export const ClassStreamResponseSchema = z.object({
    stream: z.object({
        policy: StreamPolicySchema,
        canPost: z.boolean(),
        canComment: z.boolean(),
        canModerate: z.boolean(),
        pinned: z.array(StreamPostSchema),
        posts: z.array(StreamPostSchema),
        nextBefore: z.number().int().nullable(),
        cursor: z.number().int(),
    }),
});

export const StreamPostResponseSchema = z.object({ post: StreamPostSchema });

export const StreamCommentResponseSchema = z.object({
    comment: StreamCommentSchema,
});

export const StreamPolicyResponseSchema = z.object({
    policy: StreamPolicySchema,
});

// A live or replayed post or comment.
export const StreamPostEventSchema = z.object({
    id: z.number().int(),
    postId: z.number().int(),
    kind: z.enum(['announcement', 'post', 'comment']),
    authorId: z.string(),
    authorName: z.string(),
});
// #endregion

// #region Self-host AI Schemas
export const AIStatusResponseSchema = z.object({ enabled: z.boolean() });

export const PublishStatusResponseSchema = z.object({ enabled: z.boolean() });

export const FeedbackStatusResponseSchema = z.object({ enabled: z.boolean() });

export const DriveBackupStatusSchema = z.discriminatedUnion('enabled', [
    z.object({ enabled: z.literal(false) }),
    z.object({
        enabled: z.literal(true),
        connected: z.boolean(),
        /** Null when Google doesn't share it. */
        email: z.string().nullable(),
        lastSuccessAt: z.string().nullable(),
        nextAttemptAt: z.string().nullable(),
        running: z.boolean(),
        /** The last try failed, and the server will try again. */
        retrying: z.boolean(),
        problem: z
            .enum(['reconnect', 'drive_full', 'too_large', 'stale'])
            .nullable(),
    }),
]);

// The browser is sent to this address.
export const DriveConnectResponseSchema = z.object({
    url: z.string().startsWith('https://accounts.google.com/'),
});

export const ImageStatusResponseSchema = z.object({ enabled: z.boolean() });

export const TextbookStatusResponseSchema = z.object({
    enabled: z.boolean(),
    // Missing from an older server's answer.
    courses: z
        .array(
            z.object({
                slug: z.string(),
                title: z.string(),
                // Missing from an older server's answer.
                termLanguage: z.string().optional().catch(undefined),
            })
        )
        .catch([]),
});

const TextbookCreditSchema = z.unknown().transform((value, ctx) => {
    const credit = readTextbookCredit(value);
    if (credit) return credit;
    ctx.addIssue({ code: 'custom', message: 'Unusable credit' });
    return z.NEVER;
});

const TextbookHeaderSchema = z.object({
    slug: z.string(),
    title: z.string(),
    subject: z.enum(SUBJECT_IDS).catch('other'),
    credit: TextbookCreditSchema,
    languages: z
        .object({ termLanguage: z.string(), definitionLanguage: z.string() })
        .optional(),
});

const TextbookSummarySchema = TextbookHeaderSchema.extend({
    chapters: z.number(),
    cards: z.number(),
    skipped: z.number(),
});

export const TextbookListSchema = z.object({
    books: z.array(TextbookSummarySchema),
    // Missing from an older server's answer. A newer one can list a course
    // this version can't credit, which must not cost the others.
    languageBooks: z
        .array(z.unknown())
        .catch([])
        .transform((items) =>
            items.flatMap((item) => {
                const book = TextbookSummarySchema.safeParse(item);
                return book.success ? [book.data] : [];
            })
        ),
    unavailable: z.array(z.string()),
});

export const TextbookSchema = TextbookHeaderSchema.extend({
    chapters: z.array(
        z.object({
            number: z.number(),
            label: z.string().optional(),
            title: z.string(),
            skipped: z.number(),
            cards: z.array(
                z.object({ term: z.string(), definition: z.string() })
            ),
        })
    ),
});

export const ImageSearchPageSchema = z.object({
    images: z.array(
        z.object({
            pageId: z.number(),
            imageUrl: z.string(),
            credit: z.object({
                title: z.string(),
                author: z.string().optional(),
                license: z.string(),
                sourceUrl: z.string(),
            }),
        })
    ),
    nextCursor: z.string().optional(),
    // Whether the server left out images that may not suit everyone. Missing
    // from an older server's answer.
    hidden: z.boolean().optional(),
});

export const ReportImageResponseSchema = z.object({
    // allowed: an admin has already looked at it and decided to show it.
    status: z.enum(['reported', 'allowed']),
});

export const SendFeedbackResponseSchema = z.object({ ok: z.literal(true) });
// #endregion

// #region Report Schemas
export const ReportSetResponseSchema = z.object({
    status: z.enum(['reported', 'already_reported']),
});

const ReportReasonSchema = z.enum(REPORT_REASONS);

export const HideOwnerSetsResponseSchema = z.object({
    status: z.literal('hidden'),
    count: z.number().int(),
});

export const ReportedSetsResponseSchema = z.object({
    reports: z.array(
        z.object({
            studysetUUID: z.string(),
            title: z.string(),
            listed: z.boolean(),
            shareToken: z.string().nullable().catch(null),
            owner: z.object({
                id: z.string(),
                name: z.string(),
                username: z.string().nullable(),
                email: z.string().nullable(),
                listedSets: z.number().int(),
            }),
            reportCount: z.number().int(),
            reasons: z.array(
                z.object({
                    reason: ReportReasonSchema,
                    count: z.number().int(),
                })
            ),
            details: z.array(
                z.object({
                    reason: ReportReasonSchema,
                    text: z.string(),
                    createdAt: TimestampSchema,
                })
            ),
            latestReportedAt: TimestampSchema,
        })
    ),
});

const ProfileReportReasonSchema = z.enum(PROFILE_REPORT_REASONS);

export const ReportedProfilesResponseSchema = z.object({
    reports: z.array(
        z.object({
            user: z.object({
                id: z.string(),
                name: z.string(),
                username: z.string().nullable(),
                email: z.string().nullable(),
                isAdmin: z.boolean(),
            }),
            profile: z.object({
                about: z.string(),
                enabled: z.boolean(),
                takenDown: z.boolean(),
            }),
            reported: z.array(
                z.object({ username: z.string(), about: z.string() })
            ),
            reportCount: z.number().int(),
            reasons: z.array(
                z.object({
                    reason: ProfileReportReasonSchema,
                    count: z.number().int(),
                })
            ),
            details: z.array(
                z.object({
                    reason: ProfileReportReasonSchema,
                    text: z.string(),
                    createdAt: TimestampSchema,
                })
            ),
            latestReportedAt: TimestampSchema,
        })
    ),
});

export const ProfileDecisionResponseSchema = z.object({
    status: z.enum(['taken_down', 'removed', 'dismissed']),
});

export const ReportedImagesResponseSchema = z.object({
    images: z.array(
        z.object({
            pageId: z.number().int(),
            state: z.enum(['reported', 'hidden', 'allowed']),
            reportedAt: TimestampSchema,
        })
    ),
});

export const ImageDecisionResponseSchema = z.object({
    status: z.enum(['hidden', 'allowed']),
});

export const ReportDecisionResponseSchema = z.object({
    status: z.enum(['hidden', 'unpublished', 'dismissed']),
});
// #endregion

// #region Admin User Schemas
// Drops ids this version doesn't know, so a server with a newer sign-in method
// doesn't fail the whole response.
const knownIds = <T extends string>(known: readonly T[]) =>
    z
        .array(z.string())
        .transform((ids) => known.filter((id) => ids.includes(id)));

export const AdminUsersResponseSchema = z.object({
    users: z.array(
        z.object({
            id: z.string(),
            name: z.string(),
            username: z.string().nullable(),
            email: z.string().nullable(),
            role: z.string(),
            joinedAt: TimestampSchema,
            methods: knownIds(['password', ...SOCIAL_PROVIDERS]),
            studysets: z.number().int(),
            listedSets: z.number().int(),
            bannedAt: TimestampSchema.nullable(),
            profileTakenDown: z.boolean().default(false),
        })
    ),
    total: z.number().int(),
    nextCursor: z.string().optional(),
});

export const BanUserResponseSchema = z.object({
    status: z.literal('banned'),
    hidden: z.number().int(),
});

export const UnbanUserResponseSchema = z.object({
    status: z.literal('unbanned'),
});

export const AllowProfileResponseSchema = z.object({
    status: z.literal('allowed'),
});

export const UserDeletionInfoSchema = z.object({
    name: z.string(),
    username: z.string().nullable(),
    email: z.string().nullable(),
    studysets: z.number().int(),
    publishedStudysets: z.number().int(),
    handedOverStudysets: z.number().int(),
    ownedClasses: z.number().int(),
    classStudents: z.number().int(),
    reauth: z.enum(['password', 'recent-sign-in']),
    recentSignInSecondsLeft: z.number(),
    providers: knownIds(SOCIAL_PROVIDERS),
});

export const DeleteUserResponseSchema = z.object({
    status: z.literal('deleted'),
});
// #endregion

// #region Self-host Account Deletion Schemas
export const AccountDeletionInfoSchema = z.object({
    email: z.string(),
    reauth: z.enum(['password', 'recent-sign-in']),
    recentSignInSecondsLeft: z.number(),
    providers: z.array(z.string()),
    lastAdmin: z.boolean(),
    studysets: z.number(),
    publishedStudysets: z.number(),
    // Defaults so a server from before #619 still parses.
    handedOverStudysets: z.number().default(0),
});
// #endregion

// #region Instance Branding Schemas
export const BrandingSchema = z.object({
    name: z.string().nullable(),
    // Always a data: URL, never an address to fetch from.
    logo: z
        .string()
        .regex(/^data:image\/(?:png|jpeg|webp);base64,/)
        .nullable(),
});
// #endregion

// #region Self-host Sign-in Schemas
export const AuthProvidersResponseSchema = z.object({
    providers: z.array(z.string()),
    registrationOpen: z.boolean(),
    // Missing from servers that don't have the age check yet.
    ageCheck: z.enum(['off', 'needed', 'passed', 'failed']).catch('off'),
    // Only from servers with an OIDC provider.
    oidcName: z.string().optional(),
    oidcSignUp: z.boolean().optional(),
});
// #endregion
