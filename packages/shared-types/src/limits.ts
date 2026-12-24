// The most a stored study set may take up: DynamoDB's item limit, which a set
// had to fit before. Counted in UTF-8 bytes of the whole row as JSON.
export const MAX_STUDYSET_BYTES = 400 * 1024;

// Sent as `code` with the 413 that refuses a write past an account limit.
export const ACCOUNT_LIMIT_CODES = ['STORAGE_QUOTA', 'SET_LIMIT'] as const;
export type AccountLimitCode = (typeof ACCOUNT_LIMIT_CODES)[number];
