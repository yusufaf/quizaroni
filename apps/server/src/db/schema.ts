import { sql } from 'drizzle-orm';
import type {
    AssignmentStudySettings,
    ClassInviteRole,
    ClassRole,
    PastaId,
    ProfileReportReason,
    ReportReason,
    StreamPolicy,
    StreamPostKind,
    SubjectId,
    TextbookCredit,
} from '@quizaroni/shared-types';
import {
    type AnySQLiteColumn,
    foreignKey,
    index,
    integer,
    primaryKey,
    real,
    sqliteTable,
    text,
    uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const instanceSettings = sqliteTable('instance_settings', {
    key: text('key').primaryKey(),
    value: text('value').notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

// `user` and `account` use Better Auth's field names (plus the admin plugin's
// `role`) so the auth slice can adopt these tables as they are.
export const user = sqliteTable('user', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: integer('email_verified', { mode: 'boolean' })
        .notNull()
        .default(false),
    image: text('image'),
    role: text('role').notNull().default('user'),
    // Set on accounts a teacher created with a temporary password (#275);
    // cleared when the password is changed or reset.
    mustChangePassword: integer('must_change_password', { mode: 'boolean' })
        .notNull()
        .default(false),
    // When the sign-up age check (QZ_MIN_AGE) was passed; null if it wasn't
    // asked. The birth month and year are never stored.
    ageCheckedAt: integer('age_checked_at', { mode: 'timestamp_ms' }),
    // Set while an admin has the account banned: it can't have a session.
    bannedAt: integer('banned_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const account = sqliteTable(
    'account',
    {
        id: text('id').primaryKey(),
        accountId: text('account_id').notNull(),
        providerId: text('provider_id').notNull(),
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        accessToken: text('access_token'),
        refreshToken: text('refresh_token'),
        idToken: text('id_token'),
        accessTokenExpiresAt: integer('access_token_expires_at', {
            mode: 'timestamp_ms',
        }),
        refreshTokenExpiresAt: integer('refresh_token_expires_at', {
            mode: 'timestamp_ms',
        }),
        scope: text('scope'),
        password: text('password'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [index('account_user_id_idx').on(t.userId)]
);

export const session = sqliteTable(
    'session',
    {
        id: text('id').primaryKey(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
        token: text('token').notNull().unique(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
        ipAddress: text('ip_address'),
        userAgent: text('user_agent'),
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
    },
    (t) => [index('session_user_id_idx').on(t.userId)]
);

export const verification = sqliteTable(
    'verification',
    {
        id: text('id').primaryKey(),
        identifier: text('identifier').notNull(),
        value: text('value').notNull(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [index('verification_identifier_idx').on(t.identifier)]
);

// Quizaroni's own per-user data, kept out of Better Auth's `user` row. NOCASE
// makes `Alice` and `alice` the same username; NULL (no username yet) repeats.
export const userProfile = sqliteTable(
    'user_profile',
    {
        userId: text('user_id')
            .primaryKey()
            .references(() => user.id, { onDelete: 'cascade' }),
        username: text('username'),
        metadata: text('metadata', { mode: 'json' })
            .$type<Record<string, unknown>>()
            .notNull(),
        labels: text('labels', { mode: 'json' }).$type<string[]>().notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        uniqueIndex('user_profile_username_unique').on(
            sql`${t.username} COLLATE NOCASE`
        ),
    ]
);

// What a person chose to show at /u/<username> (#935). A missing row means they
// never saved one. Who can see it is decided in profiles/access.ts.
export const publicProfile = sqliteTable('public_profile', {
    userId: text('user_id')
        .primaryKey()
        .references(() => user.id, { onDelete: 'cascade' }),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
    // Kept after the profile is turned off: from then on, old usernames are
    // held for the account (users/usernames.ts).
    firstEnabledAt: integer('first_enabled_at', { mode: 'timestamp_ms' }),
    about: text('about').notNull(),
    favoriteSubject: text('favorite_subject').$type<SubjectId>(),
    favoritePasta: text('favorite_pasta').$type<PastaId>(),
    // The trophy case, in order. No FK: every read checks the sets again.
    pinnedSets: text('pinned_sets', { mode: 'json' })
        .$type<string[]>()
        .notNull(),
    // Set while an admin has it taken down.
    hiddenAt: integer('hidden_at', { mode: 'timestamp_ms' }),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

// Names nobody else can take, so nobody takes over the address of someone
// else's profile. A held name waits for its owner. A blocked one is closed to
// everyone, can still be in use, and outlives the account. Blocked with a user,
// it came from a takedown and allowing the profile again lifts it; without one
// it stays.
export const heldUsername = sqliteTable(
    'held_username',
    {
        id: integer('id').primaryKey(),
        name: text('name').notNull(),
        userId: text('user_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        blocked: integer('blocked', { mode: 'boolean' })
            .notNull()
            .default(false),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        uniqueIndex('held_username_name_unique').on(
            sql`${t.name} COLLATE NOCASE`
        ),
        index('held_username_user_idx').on(t.userId),
    ]
);

// Cards stay nested in the set, as in DynamoDB. The id no longer implies the
// owner, so every query also filters on owner_id.
export const studyset = sqliteTable(
    'studyset',
    {
        studysetUUID: text('studyset_uuid').primaryKey(),
        ownerId: text('owner_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        username: text('username'),
        title: text('title').notNull(),
        description: text('description').notNull(),
        favorited: integer('favorited', { mode: 'boolean' }).notNull(),
        cards: text('cards', { mode: 'json' })
            .$type<Record<string, unknown>[]>()
            .notNull(),
        categories: text('categories', { mode: 'json' })
            .$type<string[]>()
            .notNull(),
        labels: text('labels', { mode: 'json' }).$type<string[]>().notNull(),
        metadata: text('metadata', { mode: 'json' })
            .$type<Record<string, unknown>>()
            .notNull(),
        lastViewed: integer('last_viewed', { mode: 'timestamp_ms' }).notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
        // Publishing. A set is listed publicly only when it's public, has been
        // published and isn't hidden. publishedAt keeps the first publish time
        // across an unpublish, so it can't be the listed flag on its own.
        subject: text('subject'),
        isPublic: integer('is_public', { mode: 'boolean' })
            .notNull()
            .default(false),
        publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
        featuredAt: integer('featured_at', { mode: 'timestamp_ms' }),
        hiddenAt: integer('hidden_at', { mode: 'timestamp_ms' }),
        // The secret in the set's share link; null while there is none. Apart
        // from isPublic: a set can be on Explore, shared by link, or both. Kept
        // readable, unlike invite tokens, so its owner can copy the link again.
        shareToken: text('share_token'),
        saveCount: integer('save_count').notNull().default(0),
        // Counts content changes. A save names the revision it was built from,
        // so one built from an old copy can be refused.
        revision: integer('revision').notNull().default(0),
        // No FK: the source may be deleted.
        copiedFrom: text('copied_from'),
        // Its own column, not metadata: clients can edit that, and copies
        // reset it. Null when no card came from a textbook.
        credits: text('credits', { mode: 'json' }).$type<TextbookCredit[]>(),
    },
    (t) => [
        index('studyset_owner_created_idx').on(t.ownerId, t.createdAt),
        index('studyset_published_idx').on(t.publishedAt, t.studysetUUID),
        index('studyset_featured_idx').on(t.featuredAt),
        // Matches LISTED (studysets/gate.ts); SQLite uses it only for queries
        // whose filter implies this one.
        index('studyset_listed_idx')
            .on(t.publishedAt, t.studysetUUID)
            .where(
                sql`${t.isPublic} = 1 and ${t.hiddenAt} is null and ${t.publishedAt} is not null`
            ),
        index('studyset_save_count_idx').on(t.saveCount),
        uniqueIndex('studyset_share_token_unique').on(t.shareToken),
    ]
);

// Only a hash of the link token is stored, so the table can't hand out links.
// An invite locked to an email is single-use; one without an email may allow
// several sign-ups up to max_uses.
export const registrationInvite = sqliteTable(
    'registration_invite',
    {
        id: text('id').primaryKey(),
        tokenHash: text('token_hash').notNull().unique(),
        email: text('email'),
        maxUses: integer('max_uses').notNull().default(1),
        uses: integer('uses').notNull().default(0),
        createdBy: text('created_by').references(() => user.id, {
            onDelete: 'set null',
        }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
        revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
    },
    (t) => [index('registration_invite_created_idx').on(t.createdAt)]
);

// Messages the server couldn't send (no SMTP, or the send failed), for the
// admin to copy links from. Successful sends are not stored.
export const mailOutbox = sqliteTable(
    'mail_outbox',
    {
        id: text('id').primaryKey(),
        kind: text('kind').$type<'password_reset' | 'invite'>().notNull(),
        recipient: text('recipient').notNull(),
        subject: text('subject').notNull(),
        body: text('body').notNull(),
        link: text('link').notNull(),
        delivery: text('delivery').$type<'outbox' | 'failed'>().notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [index('mail_outbox_expires_idx').on(t.expiresAt)]
);

// One row per reset email sent or attempted, for the per-recipient limit.
// Rows older than the window are pruned on every check.
export const resetEmailLog = sqliteTable(
    'reset_email_log',
    {
        id: text('id').primaryKey(),
        recipient: text('recipient').notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [index('reset_email_log_recipient_idx').on(t.recipient, t.createdAt)]
);

// The instance-level teacher capability, kept apart from user.role so an admin
// can also be a teacher. Roles inside a class belong to class membership.
// No row means not a teacher; a declined request deletes its row.
export const teacher = sqliteTable(
    'teacher',
    {
        userId: text('user_id')
            .primaryKey()
            .references(() => user.id, { onDelete: 'cascade' }),
        status: text('status').$type<'pending' | 'approved'>().notNull(),
        requestedAt: integer('requested_at', {
            mode: 'timestamp_ms',
        }).notNull(),
        decidedAt: integer('decided_at', { mode: 'timestamp_ms' }),
        decidedBy: text('decided_by').references(() => user.id, {
            onDelete: 'set null',
        }),
    },
    (t) => [index('teacher_status_requested_idx').on(t.status, t.requestedAt)]
);

// A class a teacher runs. Who teaches or studies in it lives in
// classroom_member, so co-teachers are only more rows.
export const classroom = sqliteTable('classroom', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    joinCode: text('join_code').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    // Set when a class is archived; an archived class grants no set access.
    archivedAt: integer('archived_at', { mode: 'timestamp_ms' }),
    // Null means the code never expires and joining with it is on. Invite
    // links (classroom_invite) ignore both.
    joinCodeExpiresAt: integer('join_code_expires_at', {
        mode: 'timestamp_ms',
    }),
    joinCodeDisabledAt: integer('join_code_disabled_at', {
        mode: 'timestamp_ms',
    }),
    // Who may write on the class stream (#281).
    postPolicy: text('post_policy')
        .$type<StreamPolicy>()
        .notNull()
        .default('all'),
    // Set when a teacher turned the class's leaderboard off.
    leaderboardDisabledAt: integer('leaderboard_disabled_at', {
        mode: 'timestamp_ms',
    }),
});

export const classroomMember = sqliteTable(
    'classroom_member',
    {
        classroomId: text('classroom_id')
            .notNull()
            .references(() => classroom.id, { onDelete: 'cascade' }),
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        role: text('role').$type<ClassRole>().notNull(),
        joinedAt: integer('joined_at', { mode: 'timestamp_ms' }).notNull(),
        // When the student joined the class's leaderboard; null if they
        // haven't. Only study after this counts.
        leaderboardJoinedAt: integer('leaderboard_joined_at', {
            mode: 'timestamp_ms',
        }),
    },
    (t) => [
        primaryKey({ columns: [t.classroomId, t.userId] }),
        index('classroom_member_user_idx').on(t.userId),
        // One owner per class; co-teachers (#274) are further non-owner rows.
        uniqueIndex('classroom_member_owner_unique')
            .on(t.classroomId)
            .where(sql`${t.role} = 'owner'`),
    ]
);

// What a student on the class's leaderboard studied: one row per session and
// local day, since a session left open can go on the next day. Goes with the
// membership. A deleted set keeps the points earned on it.
export const classroomActivity = sqliteTable(
    'classroom_activity',
    {
        classroomId: text('classroom_id').notNull(),
        userId: text('user_id').notNull(),
        // The device's id for the session.
        sessionId: text('session_id').notNull(),
        // YYYY-MM-DD where the student was.
        localDay: text('local_day').notNull(),
        studysetUUID: text('studyset_uuid').references(
            () => studyset.studysetUUID,
            { onDelete: 'set null' }
        ),
        activeSeconds: integer('active_seconds').notNull(),
        cards: integer('cards').notNull(),
        completed: integer('completed', { mode: 'boolean' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        primaryKey({
            columns: [t.classroomId, t.userId, t.sessionId, t.localDay],
        }),
        foreignKey({
            columns: [t.classroomId, t.userId],
            foreignColumns: [
                classroomMember.classroomId,
                classroomMember.userId,
            ],
        }).onDelete('cascade'),
        index('classroom_activity_day_idx').on(t.classroomId, t.localDay),
        index('classroom_activity_studyset_idx').on(t.studysetUUID),
    ]
);

// Class stream posts and their comments in one table, so a row id is the
// stream's event id and a reconnect can replay everything after it.
export const classroomPost = sqliteTable(
    'classroom_post',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        classroomId: text('classroom_id')
            .notNull()
            .references(() => classroom.id, { onDelete: 'cascade' }),
        // Null on a top-level post; a comment's post otherwise.
        parentId: integer('parent_id').references(
            (): AnySQLiteColumn => classroomPost.id,
            { onDelete: 'cascade' }
        ),
        authorId: text('author_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        kind: text('kind').$type<StreamPostKind>().notNull(),
        body: text('body').notNull(),
        pinnedAt: integer('pinned_at', { mode: 'timestamp_ms' }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        index('classroom_post_classroom_idx').on(t.classroomId, t.id),
        index('classroom_post_parent_idx').on(t.parentId, t.id),
    ]
);

// An account a teacher created from a class roster (#275). Kept so a later
// teacher-reset feature can tell which class's teachers may manage it.
export const provisionedAccount = sqliteTable('provisioned_account', {
    userId: text('user_id')
        .primaryKey()
        .references(() => user.id, { onDelete: 'cascade' }),
    classroomId: text('classroom_id').references(() => classroom.id, {
        onDelete: 'set null',
    }),
    createdBy: text('created_by').references(() => user.id, {
        onDelete: 'set null',
    }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});

// Only a hash of the token is stored, like registration_invite. A row is
// deleted when revoked; max_uses and expires_at null mean no limit.
export const classroomInvite = sqliteTable(
    'classroom_invite',
    {
        id: text('id').primaryKey(),
        classroomId: text('classroom_id')
            .notNull()
            .references(() => classroom.id, { onDelete: 'cascade' }),
        tokenHash: text('token_hash').notNull().unique(),
        role: text('role').$type<ClassInviteRole>().notNull(),
        maxUses: integer('max_uses'),
        uses: integer('uses').notNull().default(0),
        createdBy: text('created_by').references(() => user.id, {
            onDelete: 'set null',
        }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    },
    (t) => [
        index('classroom_invite_classroom_idx').on(t.classroomId, t.createdAt),
    ]
);

// Which sets a class shares. A set leaves every class when it is deleted.
export const classroomStudyset = sqliteTable(
    'classroom_studyset',
    {
        classroomId: text('classroom_id')
            .notNull()
            .references(() => classroom.id, { onDelete: 'cascade' }),
        studysetUUID: text('studyset_uuid')
            .notNull()
            .references(() => studyset.studysetUUID, { onDelete: 'cascade' }),
        addedBy: text('added_by').references(() => user.id, {
            onDelete: 'set null',
        }),
        addedAt: integer('added_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.classroomId, t.studysetUUID] }),
        index('classroom_studyset_studyset_idx').on(t.studysetUUID),
    ]
);

// A set a class's teachers assigned. Students see it only while the set is
// still shared with the class; the class's teachers always do. While it exists
// the set can't be deleted (#619).
export const classroomAssignment = sqliteTable(
    'classroom_assignment',
    {
        id: text('id').primaryKey(),
        classroomId: text('classroom_id')
            .notNull()
            .references(() => classroom.id, { onDelete: 'cascade' }),
        studysetUUID: text('studyset_uuid')
            .notNull()
            .references(() => studyset.studysetUUID, { onDelete: 'cascade' }),
        title: text('title').notNull(),
        dueAt: integer('due_at', { mode: 'timestamp_ms' }),
        createdBy: text('created_by').references(() => user.id, {
            onDelete: 'set null',
        }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        // A snapshot taken at creation (#280); '{}' on rows from before it
        // reads as unrestricted.
        settings: text('settings', { mode: 'json' })
            .$type<Partial<AssignmentStudySettings>>()
            .notNull()
            .default({}),
    },
    (t) => [
        index('classroom_assignment_classroom_idx').on(t.classroomId, t.dueAt),
    ]
);

// One study session a student ran, uploaded from the device. The id is the
// client's, so re-sending it is idempotent.
export const studySession = sqliteTable(
    'study_session',
    {
        id: text('id').primaryKey(),
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        // Nullable for opt-in personal study later; assignment sync requires it.
        assignmentId: text('assignment_id').references(
            () => classroomAssignment.id,
            { onDelete: 'cascade' }
        ),
        studysetUUID: text('studyset_uuid')
            .notNull()
            .references(() => studyset.studysetUUID, { onDelete: 'cascade' }),
        mode: text('mode').notNull(),
        totalCards: integer('total_cards').notNull(),
        startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
        completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
        receivedAt: integer('received_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        index('study_session_assignment_idx').on(t.assignmentId, t.userId),
        index('study_session_user_idx').on(t.userId),
        index('study_session_studyset_idx').on(t.studysetUUID),
    ]
);

// One answer. prompt is the card's term when the answer arrived, so a card
// deleted later still reads in results.
export const studyAttempt = sqliteTable(
    'study_attempt',
    {
        id: text('id').primaryKey(),
        sessionId: text('session_id')
            .notNull()
            .references(() => studySession.id, { onDelete: 'cascade' }),
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        cardUUID: text('card_uuid').notNull(),
        prompt: text('prompt').notNull(),
        correct: integer('correct', { mode: 'boolean' }).notNull(),
        answeredAt: integer('answered_at', { mode: 'timestamp_ms' }).notNull(),
        receivedAt: integer('received_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        index('study_attempt_session_idx').on(t.sessionId, t.answeredAt),
        index('study_attempt_user_idx').on(t.userId),
    ]
);

// One user's FSRS state for one card (#289). No FK on the set: progress can
// be for a class or public set, or a set not uploaded yet. seq orders the
// user's changes for pulls; see card_progress_reset.
export const cardProgress = sqliteTable(
    'card_progress',
    {
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        cardUUID: text('card_uuid').notNull(),
        studysetUUID: text('studyset_uuid').notNull(),
        lastStudied: integer('last_studied', {
            mode: 'timestamp_ms',
        }).notNull(),
        nextReview: integer('next_review', { mode: 'timestamp_ms' }).notNull(),
        stability: real('stability').notNull(),
        difficulty: real('difficulty').notNull(),
        state: text('state').notNull(),
        reps: integer('reps').notNull(),
        lapses: integer('lapses').notNull(),
        scheduledDays: integer('scheduled_days').notNull(),
        learningSteps: integer('learning_steps').notNull(),
        masteryLevel: text('mastery_level').notNull(),
        seq: integer('seq').notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.cardUUID] }),
        index('card_progress_user_seq_idx').on(t.userId, t.seq),
        index('card_progress_user_set_idx').on(t.userId, t.studysetUUID),
    ]
);

// A set's progress was started over at reset_at: older rows are gone and
// stay gone. Kept so other devices pull the reset, and so a late push of an
// older review can't bring a row back. Never deleted on its own, which keeps
// max(seq) from going backwards.
export const cardProgressReset = sqliteTable(
    'card_progress_reset',
    {
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        studysetUUID: text('studyset_uuid').notNull(),
        resetAt: integer('reset_at', { mode: 'timestamp_ms' }).notNull(),
        seq: integer('seq').notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.studysetUUID] }),
        index('card_progress_reset_user_seq_idx').on(t.userId, t.seq),
    ]
);

// One user's open report on a listed set (#570). A row exists only while the
// report is open: hiding, unpublishing or dismissing deletes the set's rows.
export const studysetReport = sqliteTable(
    'studyset_report',
    {
        studysetUUID: text('studyset_uuid')
            .notNull()
            .references(() => studyset.studysetUUID, { onDelete: 'cascade' }),
        reporterId: text('reporter_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        reason: text('reason').$type<ReportReason>().notNull(),
        details: text('details'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.studysetUUID, t.reporterId] }),
        index('studyset_report_reporter_idx').on(t.reporterId),
    ]
);

// One user's open report on a public profile (#936). Like a set's, a row exists
// only while the report is open. It keeps the username and about text as they
// were, because the person can change both before an admin looks.
export const profileReport = sqliteTable(
    'profile_report',
    {
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        reporterId: text('reporter_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        reason: text('reason').$type<ProfileReportReason>().notNull(),
        details: text('details'),
        username: text('username').notNull(),
        about: text('about').notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.userId, t.reporterId] }),
        index('profile_report_reporter_idx').on(t.reporterId),
    ]
);

// An image from image search that someone reported (#900). It stays out of
// search until an admin allows it, and the row stays after the decision, so a
// new report can't undo it. The reporter is kept to trace abuse, not shown.
export const reportedImage = sqliteTable(
    'reported_image',
    {
        /** The file's page id on Wikimedia Commons. */
        pageId: integer('page_id').primaryKey(),
        reporterId: text('reporter_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        state: text('state')
            .$type<'reported' | 'hidden' | 'allowed'>()
            .notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        decidedAt: integer('decided_at', { mode: 'timestamp_ms' }),
    },
    (t) => [index('reported_image_reporter_idx').on(t.reporterId)]
);

// A user's weekly backup to their own Google Drive (#677). The token is
// encrypted with a key that isn't in this database; it is null once Google or
// a password change ended the access, until the user connects again.
export const driveBackup = sqliteTable(
    'drive_backup',
    {
        userId: text('user_id')
            .primaryKey()
            .references(() => user.id, { onDelete: 'cascade' }),
        // New on every connect, so an older run can't write its result here.
        connectionId: text('connection_id').notNull(),
        googleAccountId: text('google_account_id').notNull(),
        googleEmail: text('google_email'),
        refreshTokenEnc: text('refresh_token_enc'),
        folderId: text('folder_id'),
        // Newest first, one per day.
        files: text('files', { mode: 'json' })
            .$type<{ id: string; date: string }[]>()
            .notNull(),
        lastHash: text('last_hash'),
        lastSuccessAt: integer('last_success_at', { mode: 'timestamp_ms' }),
        nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' }),
        failures: integer('failures').notNull().default(0),
        status: text('status')
            .$type<
                'ok' | 'retrying' | 'reconnect' | 'drive_full' | 'too_large'
            >()
            .notNull(),
        notifiedAt: integer('notified_at', { mode: 'timestamp_ms' }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (t) => [index('drive_backup_next_attempt_idx').on(t.nextAttemptAt)]
);
