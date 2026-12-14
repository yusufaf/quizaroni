import { DISPLAY_NAME_MAX, isValidUsername } from './username';

// Crockford base32 without 0 and 1: no O/0, I/L/1 or U to misread.
export const JOIN_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const JOIN_CODE_LENGTH = 8;
export const CLASS_NAME_MAX = 100;

export type ClassRole = 'owner' | 'co_teacher' | 'student';

const JOIN_CODE_PATTERN = new RegExp(
    `^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`
);

// Accepts what people type or paste: any case, spaces and the display hyphen.
export const normalizeJoinCode = (input: string): string | null => {
    const code = input.toUpperCase().replace(/[\s-]/g, '');
    return JOIN_CODE_PATTERN.test(code) ? code : null;
};

export const formatJoinCode = (code: string): string =>
    `${code.slice(0, 4)}-${code.slice(4)}`;

export type ClassInviteRole = Exclude<ClassRole, 'owner'>;

export const JOIN_EXPIRY_DAYS_MAX = 365;
export const CLASS_INVITE_USES_MAX = 1000;
export const CLASS_INVITES_MAX = 50;

export const ASSIGNMENT_TITLE_MAX = 200;

// Per-assignment study settings (#280). They guide practice and run on the
// student's device; the server enforces only maxAttempts. 'review' studies
// only due cards, so it can't be assigned.
export const ASSIGNABLE_STUDY_MODES = [
    'flashcards',
    'multiple-choice',
    'matching',
    'type-write',
] as const;
export type AssignableStudyMode = (typeof ASSIGNABLE_STUDY_MODES)[number];

export const ASSIGNMENT_TIME_PER_CARD_MIN = 10;
export const ASSIGNMENT_TIME_PER_CARD_MAX = 120;
export const ASSIGNMENT_MAX_ATTEMPTS_LIMIT = 100;
export const ASSIGNMENT_TARGET_ACCURACY_MIN = 1;
export const ASSIGNMENT_TARGET_ACCURACY_MAX = 100;

export type AssignmentStudySettings = {
    modes: AssignableStudyMode[];
    // true forces shuffle on; false leaves it to the student.
    shuffle: boolean;
    // Seconds per card in multiple choice; null leaves timing to the student.
    timePerCard: number | null;
    maxAttempts: number | null;
    hideResults: boolean;
    // Informational: never changes completion.
    targetAccuracy: number | null;
};

// Unrestricted, so an assignment stored before #280 behaves as it did.
export const DEFAULT_ASSIGNMENT_SETTINGS: AssignmentStudySettings = {
    modes: [...ASSIGNABLE_STUDY_MODES],
    shuffle: false,
    timePerCard: null,
    maxAttempts: null,
    hideResults: false,
    targetAccuracy: null,
};

const isIntIn = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max;

const nullableIntIn = (min: number, max: number) => (value: unknown) =>
    value === null || isIntIn(value, min, max);

const isBoolean = (value: unknown) => typeof value === 'boolean';

const isModeList = (value: unknown) =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((mode) =>
        (ASSIGNABLE_STUDY_MODES as readonly unknown[]).includes(mode)
    );

const SETTING_CHECKS: Record<
    keyof AssignmentStudySettings,
    (value: unknown) => boolean
> = {
    modes: isModeList,
    shuffle: isBoolean,
    timePerCard: nullableIntIn(
        ASSIGNMENT_TIME_PER_CARD_MIN,
        ASSIGNMENT_TIME_PER_CARD_MAX
    ),
    maxAttempts: nullableIntIn(1, ASSIGNMENT_MAX_ATTEMPTS_LIMIT),
    hideResults: isBoolean,
    targetAccuracy: nullableIntIn(
        ASSIGNMENT_TARGET_ACCURACY_MIN,
        ASSIGNMENT_TARGET_ACCURACY_MAX
    ),
};

const isSettingKey = (key: string): key is keyof AssignmentStudySettings =>
    Object.prototype.hasOwnProperty.call(SETTING_CHECKS, key);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Builds settings from layers, later layers winning field by field. Each
 * field is checked on its own, so a stored or hand-edited layer loses only
 * its bad fields; unknown keys and non-object layers are skipped.
 */
export const resolveAssignmentSettings = (
    ...layers: unknown[]
): AssignmentStudySettings => {
    const resolved: AssignmentStudySettings = {
        ...DEFAULT_ASSIGNMENT_SETTINGS,
        modes: [...DEFAULT_ASSIGNMENT_SETTINGS.modes],
    };
    for (const layer of layers) {
        if (!isPlainObject(layer)) continue;
        for (const [key, value] of Object.entries(layer)) {
            if (!isSettingKey(key) || !SETTING_CHECKS[key](value)) continue;
            if (key === 'modes') {
                const chosen = value as AssignableStudyMode[];
                resolved.modes = ASSIGNABLE_STUDY_MODES.filter((mode) =>
                    chosen.includes(mode)
                );
            } else {
                (resolved as Record<string, unknown>)[key] = value;
            }
        }
    }
    return resolved;
};

// Strict: every present key is known and valid.
export const isValidAssignmentSettingsInput = (
    input: unknown
): input is Partial<AssignmentStudySettings> =>
    isPlainObject(input) &&
    Object.entries(input).every(
        ([key, value]) => isSettingKey(key) && SETTING_CHECKS[key](value)
    );

// Compares the rounded percentage the UI shows, so "80%" never reads as
// short of an 80% target.
export const meetsTarget = (
    accuracy: number | null | undefined,
    target: number | null
): boolean =>
    accuracy != null && target !== null && Math.round(accuracy) >= target;

// randomBytes(32) in base64url.
export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// Answer sync for assignment sessions (#278). Rows carry client ids, so
// re-sending a batch is idempotent.
export const ANSWER_BATCH_SESSIONS_MAX = 50;
export const ANSWER_BATCH_ATTEMPTS_MAX = 200;
// Code points, counted by truncateText.
export const ATTEMPT_PROMPT_MAX = 300;

export type AnswerSessionInput = {
    id: string;
    userId: string;
    assignmentId: string;
    studysetUUID: string;
    mode: string;
    totalCards: number;
    startedAt: string;
    completedAt: string | null;
};

export type AnswerAttemptInput = {
    id: string;
    sessionId: string;
    userId: string;
    cardUUID: string;
    correct: boolean;
    answeredAt: string;
    prompt: string;
};

export type AnswerBatch = {
    sessions: AnswerSessionInput[];
    attempts: AnswerAttemptInput[];
    // The device's clock at upload, so the server can correct a fast clock
    // the same way for every batch.
    sentAt?: string;
};

export type AnswerRejectReason =
    | 'invalid'
    | 'wrong_user'
    | 'no_assignment'
    | 'not_student'
    | 'set_mismatch'
    | 'unknown_session'
    | 'too_many'
    | 'max_attempts';

export type AnswerRowResults = {
    accepted: string[];
    rejected: { id: string; reason: AnswerRejectReason }[];
};

export type AnswerBatchResult = {
    sessions: AnswerRowResults;
    attempts: AnswerRowResults;
};

// Student accounts a teacher creates from a roster (#275).
export const CLASS_BULK_STUDENTS_MAX = 100;

// A missing or blank username is assigned from the name.
export type BulkStudentInput = { name: string; username?: string | null };

export type BulkStudentRowError = {
    // 0-based index into the submitted rows.
    row: number;
    field: 'name' | 'username';
    reason: 'invalid' | 'duplicate' | 'taken';
};

export type CreatedStudent = {
    userId: string;
    name: string;
    username: string;
    password: string;
};

export const normalizeBulkStudentRows = (
    rows: BulkStudentInput[]
): BulkStudentInput[] =>
    rows.map((row) => ({
        name: row.name.trim(),
        username: row.username?.trim() || null,
    }));

const NAME_FORBIDDEN = /[\p{Cc}\p{Zl}\p{Zp}]/u;

// Expects normalized rows. Only the second and later uses of a username
// are marked, so the teacher sees which rows to change.
export const validateBulkStudentRows = (
    rows: BulkStudentInput[]
): BulkStudentRowError[] => {
    const errors: BulkStudentRowError[] = [];
    const seen = new Set<string>();
    rows.forEach((row, index) => {
        if (
            row.name.length < 1 ||
            row.name.length > DISPLAY_NAME_MAX ||
            NAME_FORBIDDEN.test(row.name)
        ) {
            errors.push({ row: index, field: 'name', reason: 'invalid' });
        }
        if (row.username == null) return;
        if (!isValidUsername(row.username)) {
            errors.push({ row: index, field: 'username', reason: 'invalid' });
            return;
        }
        const key = row.username.toLowerCase();
        if (seen.has(key)) {
            errors.push({ row: index, field: 'username', reason: 'duplicate' });
        }
        seen.add(key);
    });
    return errors;
};

// Class stream (#281): who may write there, set per class by its teachers.
// Teachers can always post and comment.
export const STREAM_POLICIES = ['all', 'comment_only', 'teacher_only'] as const;
export type StreamPolicy = (typeof STREAM_POLICIES)[number];
export const isStreamPolicy = (value: unknown): value is StreamPolicy =>
    (STREAM_POLICIES as readonly unknown[]).includes(value);

// Top-level posts are announcements (by a teacher) or posts (by a student).
export type StreamPostKind = 'announcement' | 'post' | 'comment';
// UTF-16 units after trimming, as a text field's maxLength counts them.
export const STREAM_TEXT_MAX = 5000;
export const STREAM_PAGE_SIZE = 30;
