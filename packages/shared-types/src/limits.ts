// The most a stored study set may take up: DynamoDB's item limit, which a set
// had to fit before. Counted in UTF-8 bytes of the whole row as JSON.
export const MAX_STUDYSET_BYTES = 400 * 1024;
