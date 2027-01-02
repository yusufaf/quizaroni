import { DATE_FORMATS, DOWNLOAD_FILE_TYPES, TIME_FORMATS } from './constants/';
import { LabelsDialogTab } from 'components/ManageLabelsDialog/constants';
import type {
    AvatarPresetId,
    Card,
    StudysetBase,
    Timestamp,
    UnpublishedOnSave,
    UUID,
} from '@quizaroni/shared-types';
import type { SocialProvider } from 'shared/auth/session/providers';
import type {
    DarkThemeId,
    LightThemeId,
    ThemeId,
    ThemeModePref,
} from 'shared/theme/themeIds';

// #region Utility Types
export type TODO = any;

/** A value JSON.stringify round-trips. `undefined` is allowed on object
 * values so optional fields fit; stringify drops those keys. */
export type JsonValue =
    | string
    | number
    | boolean
    | null
    | JsonValue[]
    | { [key: string]: JsonValue | undefined };
export type { UUID, Timestamp } from '@quizaroni/shared-types';
// #endregion

// #region Theme
export type ThemeName = 'light' | 'dark';
// #endregion

// #region Studysets
export type {
    Card,
    CardFileMetadata,
    Note,
    PrintConfig,
    StudysetMetadata,
} from '@quizaroni/shared-types';

/** The client-side shape. The API's persisted record also carries a PK/SK
 * key pair; `updatedAt` comes back in responses. */
export type Studyset = StudysetBase & { updatedAt?: Timestamp };

/** What the study modes read of a set. All a logged-out visitor's has. */
export type StudiedSet = Pick<
    Studyset,
    'studysetUUID' | 'title' | 'cards' | 'credits'
> & { metadata?: Partial<Studyset['metadata']> };

// #endregion

// #region User
export type User = {
    createdAt: Timestamp;
    email: string;
    labels: string[];
    metadata: {
        avatar?: AvatarMetadata;
        confirmDestructiveActions?: boolean;
        darkTheme?: DarkThemeId;
        defaultDownloadFormat: DownloadSetFormat;
        /** @deprecated Nothing reads or writes it; kept so old JSON backups still import. */
        defaultTheme: AppTheme;
        density?: 'compact' | 'standard' | 'comfortable';
        fontSizeScale?: number;
        homeView: HomeView;
        lightTheme?: LightThemeId;
        namedColors: NamedColor[];
        notifications?: NotificationPreferences;
        gamification?: GamificationState;
        customAchievements?: CustomAchievement[];
        preferredDateFormat: PreferredDateFormat;
        preferredTimeFormat?: PreferredTimeFormat;
        showSeconds?: boolean;
        themeAccents?: Partial<Record<ThemeId, string>>;
        themeMode?: ThemeModePref;
        ttsVoice?: string;
        hapticsEnabled?: boolean;
        aiProvider?: 'openai' | 'anthropic' | 'google';
        aiModel?: string;
        visibleColumns?: Record<string, boolean>;
    };
    username: string | null;
    userUUID: UUID;
};

export type AppTheme = 'light' | 'dark';
export type HomeView = 'table' | 'grid' | 'html' | 'folders';
export type { ViewSetLayout } from '@quizaroni/shared-types';
export type NamedColor = { color: string; name: string };

export type PreferredDateFormat =
    (typeof DATE_FORMATS)[keyof typeof DATE_FORMATS];

export type PreferredTimeFormat =
    (typeof TIME_FORMATS)[keyof typeof TIME_FORMATS];

export type DownloadSetFormat =
    (typeof DOWNLOAD_FILE_TYPES)[keyof typeof DOWNLOAD_FILE_TYPES];

export type AvatarMetadata = {
    type: 'dicebear' | 'upload';
    value: string;
    /** Which preset it is, for the server to draw on a public profile. */
    preset?: AvatarPresetId;
};

// #region Notification Types
export type NotificationMode = 'calm' | 'regular' | 'power-user' | 'custom';

export type EmailNotificationSettings = {
    enabled: boolean;
    studyReminders: boolean;
    streakAlerts: boolean;
    weeklyDigest: boolean;
    inactivityNudges: boolean;
    digestDay?: number; // 0-6 (Sunday-Saturday)
};

export type QuietHoursSettings = {
    enabled: boolean;
    start: string; // HH:mm
    end: string; // HH:mm
    timezone: string;
};

export type StudysetNotificationPrefs = {
    studysetUUID: UUID;
    enabled: boolean;
    reminderTime?: string; // HH:mm
    reminderDays?: number[]; // 0-6 (Sunday-Saturday)
};

export type NotificationPreferences = {
    enabled: boolean;
    mode: NotificationMode;
    email: EmailNotificationSettings;
    quietHours: QuietHoursSettings;
    snoozeUntil?: Timestamp;
    studysetPrefs: StudysetNotificationPrefs[];
};
// #endregion

// Study Mode Types
export type StudyMode =
    | 'flashcards'
    | 'multiple-choice'
    | 'matching'
    | 'type-write'
    | 'review';

export type StudySessionState = {
    studysetUUID: UUID;
    mode: StudyMode;
    currentCardIndex: number;
    cards: Card[];
    answers: StudyAnswer[];
    startTime: Timestamp;
    endTime?: Timestamp;
    score: number;
    streak: number;
    maxStreak: number;
    settings: StudySessionSettings;
    // Set when the session was started from a class assignment.
    assignmentId?: UUID;
    // A logged-out visitor's session on a public set: the store saves none
    // of it.
    guest?: boolean;
    // Made at start, so queued answers can name their session (#278).
    sessionId?: UUID;
    // Which of the set's cards it studies (#424): 'all', 'starred' or
    // 'category:<name>'. Older sessions have none, meaning all.
    cardFilter?: string;
    // Set when the session retries the cards missed in the last one (#427).
    retryCardUUIDs?: UUID[];
    // Review's new cards (#428): kept after the due ones when shuffled, and
    // kept by a resumed session while still unstudied.
    newCardUUIDs?: UUID[];
};

export type StudyAnswer = {
    cardUUID: UUID;
    correct: boolean;
    timeSpent: number;
    hintsUsed: number;
    answer?: string;
    selectedOption?: number;
    // Set by the store when it records the answer.
    answeredAt?: Timestamp;
};

// Which side of a card the student answers with (#426); the other side is
// the prompt. Mixed picks a side per card.
export type AnswerWith = 'definition' | 'term' | 'mixed';
export type CardSide = 'term' | 'definition';

export type StudySessionSettings = {
    shuffleCards: boolean;
    timedMode: boolean;
    timePerCard?: number;
    audioEnabled: boolean;
    autoAdvance: boolean;
    difficulty: 'easy' | 'medium' | 'hard';
    hideImages: boolean;
    answerWith: AnswerWith;
    // Review's cap on never-studied cards per session (#428).
    newCardsPerSession: number;
};

export type StudySessionResult = {
    sessionUUID: UUID;
    studysetUUID: UUID;
    mode: StudyMode;
    totalCards: number;
    // Different cards answered: cards can be passed over without an answer.
    answeredCards?: number;
    correctAnswers: number;
    score: number;
    timeSpent: number;
    accuracy: number;
    streak: number;
    completedAt: Timestamp;
    achievements: string[];
    assignmentId?: UUID;
    guest?: boolean;
    // Cards whose first answer was wrong, in the order they were answered.
    missedCardUUIDs?: UUID[];
    // Assignment sessions: accuracy by the teacher's rule (first answer per
    // card), null with no answers (#280).
    assignmentAccuracy?: number | null;
};

export type SrsState = 'New' | 'Learning' | 'Review' | 'Relearning';

export type CardProgress = {
    cardUUID: UUID;
    lastStudied: Timestamp;
    nextReview: Timestamp;
    // FSRS memory state (ts-fsrs Card); see shared/utilities/srs.ts
    stability: number;
    difficulty: number;
    state: SrsState;
    reps: number;
    lapses: number;
    scheduledDays: number;
    learningSteps: number;
    masteryLevel: 'new' | 'learning' | 'review' | 'mastered';
};

export type Achievement = {
    id: string;
    unlockedAt: Timestamp;
    title: string;
    description: string;
    icon: string;
    isCustom?: boolean;
};

export type AchievementMetric =
    | 'daily_streak'
    | 'total_sessions'
    | 'total_cards'
    | 'session_streak'
    | 'perfect_session'
    | 'studyset_sessions';

export type PresetAchievementDef = {
    id: string;
    metric: AchievementMetric;
    threshold: number;
    icon: string;
    i18nKey: string;
};

export type CustomAchievement = {
    id: string;
    title: string;
    description: string;
    icon: string;
    metric: AchievementMetric;
    threshold: number;
    studysetUUID?: UUID;
    createdAt: Timestamp;
    unlockedAt?: Timestamp;
};

export type GamificationState = {
    currentStreak: number;
    longestStreak: number;
    lastStudyDate: string | null;
    unlockedAchievementIds: string[];
    unlockedAtById: Record<string, Timestamp>;
    studiedStudysetUUIDs: UUID[];
    studysetSessionCounts: Record<UUID, number>;
};

export type StudyStatistics = {
    totalSessions: number;
    totalCardsStudied: number;
    averageAccuracy: number;
    totalTimeSpent: number;
    achievements: Achievement[];
    progressByStudyset: Map<UUID, StudysetProgress>;
};

export type StudysetProgress = {
    studysetUUID: UUID;
    cardsProgress: CardProgress[];
    lastSessionDate: Timestamp;
    sessionsCount: number;
    masteredCards: number;
};

// #endregion

/* RTK Query Types */

export type BaseResponse = {
    message: string;
};

export type StudysetUUIDPayload = {
    studysetUUID: UUID;
};

export type GetAllStudysetsRequest = {};

export type GetAllStudysetsResponse = {
    studysets: Studyset[];
};

export type GetStudysetResponse = {
    studyset: Studyset;
};

export type GetStudysetRequest = StudysetUUIDPayload;

export type CreateStudysetResponse = {
    studyset: Studyset;
};

export type DeleteStudysetRequest = StudysetUUIDPayload;

export type BatchDeleteStudysetsRequest = {
    studysetUUIDs: UUID[];
};

export type BatchDeleteStudysetsResponse = BaseResponse;

export type DuplicateStudysetRequest = StudysetUUIDPayload;

export type CopyPublicStudysetRequest = StudysetUUIDPayload;

export type BatchDuplicateStudysetsRequest = {
    studysetUUIDs: UUID[];
};

export type BatchDuplicateStudysetsResponse = BaseResponse;

export type Updates = Record<string, any>;

export type UpdateStudysetRequest = {
    studysetUUID: string;
    updates: Updates;
    isMetadataUpdate?: boolean;
    /**
     * The copy `updates` was built from. A save of cards or other content
     * needs it to merge with changes made elsewhere; without it, the save is
     * refused.
     */
    base?: Studyset;
};

export type UpdateStudysetResponse = BaseResponse & {
    studyset: Studyset;
    unpublished?: UnpublishedOnSave;
};

export type FavoriteStudysetRequest = StudysetUUIDPayload & {
    favorited: boolean;
};

// Users API
export type GetUserRequest = {};
export type GetUserResponse = {
    user: User;
};

export type UpdateUserMetadataRequest = {
    updates: Updates;
};

export type UpdateUsernameRequest = {
    username: string;
};

export type AccountDeletionInfo = {
    email: string;
    reauth: 'password' | 'recent-sign-in';
    recentSignInSecondsLeft: number;
    providers: SocialProvider[];
    lastAdmin: boolean;
    studysets: number;
    publishedStudysets: number;
    handedOverStudysets: number;
};

export type UpdateNotificationPreferencesRequest = {
    updates: Partial<NotificationPreferences>;
};

export type UpdateGamificationRequest = {
    gamification: GamificationState;
    customAchievements: CustomAchievement[];
};

export type UpdateGamificationResponse = {
    message: string;
    gamification: GamificationState;
    customAchievements: CustomAchievement[];
};

export type DownloadUserDataRequest = {
    includeStudysets: boolean;
};

export type CreateNoteResponse = BaseResponse & {
    studyset: Studyset;
    noteUUID: string;
};

export type CreateNoteRequest = StudysetUUIDPayload & {
    cardUUID: UUID;
};

export type DeleteNoteRequest = StudysetUUIDPayload & {
    cardUUID: UUID;
    noteUUID: UUID;
};

export type EditNoteRequest = StudysetUUIDPayload & {
    cardUUID: UUID;
    noteUUID: UUID;
    text: string;
};

export type CreateLabelRequest = {
    label: string;
    studysetUUID?: UUID;
    updateStudysetLabel?: boolean;
};

export type DeleteLabelRequest = {
    labelsToDelete: string[];
};

export type EditLabelRequest = {
    index: number;
    oldLabel: string;
    newLabel: string;
};

export type ChangeLabelRequest = {
    studysetUUID: UUID;
    newLabel: string; // deprecated - use UpdateStudysetLabelsRequest
};

export type UpdateStudysetLabelsRequest = {
    studysetUUID: UUID;
    labels: string[];
};

export type BatchUpdateStudysetLabelsRequest = {
    studysetUpdates: [UUID, string[]][]; // [studysetUUID, labels[]]
    mode?: 'add'; // Keep each set's labels; without it they are replaced
};

export type { FileMetadata } from '@quizaroni/shared-types';

export type Part = {
    ETag: string;
    PartNumber: number;
};

// #region File Upload
export type InitiateMultipartUploadRequest = {
    contentType: string;
    fileName: string;
    studysetUUID?: UUID;
};

export type InitiateMultipartUploadResponse = {
    key: string;
    uploadId: string | undefined;
};

export type GetMultipartSignedUploadUrlsRequest = {
    key: string;
    numParts: number;
    uploadId: string;
};

export type GetMultipartSignedUploadUrlsResponse = {
    signedURLs: Record<number, string>;
};

export type CompleteMultipartUploadRequest = {
    association?: 'term' | 'definition';
    cardUUID?: string;
    fileName?: string;
    key: string;
    parts: Part[];
    studysetUUID?: UUID;
    uploadId: string;
};

export type UploadProfilePictureRequest = {
    imageData: string;
    fileName: string;
    contentType: string;
};

export type UploadProfilePictureResponse = {
    message: string;
    url: string;
};
// #endregion

// #region Redux

export type SortDirection = 'asc' | 'dsc';

export type ConfirmDialogProps = {
    cancelButtonText?: string;
    confirmButtonText?: string;
    dialogMessage?: string;
    open: boolean;
    title: string;
    type: string;
    props?: any;
    /** Gives the confirm button the theme's `error` color. */
    destructive?: boolean;
    /** For actions the dialog has no `type` for. */
    onConfirm?: () => void;
};

export type LabelsDialogProps = {
    open: boolean;
    studysetUUID?: string;
    selectedStudysetUUIDs?: string[];
    tab?: LabelsDialogTab;
};

// export type ViewSetDialog =

export type OpenCardNotes = Set<UUID>;

export type ColorPickerType = 'textColor' | 'backgroundColor';

// #endregion
