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
    | 'too_many';

export type AnswerRowResults = {
    accepted: string[];
    rejected: { id: string; reason: AnswerRejectReason }[];
};

export type AnswerBatchResult = {
    sessions: AnswerRowResults;
    attempts: AnswerRowResults;
};
