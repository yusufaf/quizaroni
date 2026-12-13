// Accounts a teacher creates from a class roster (#275) have no email of
// their own. Reserved (RFC 2606): mail to it can never be delivered.
export const PLACEHOLDER_EMAIL_DOMAIN = 'student.quizaroni.invalid';

export const placeholderEmail = (userId: string): string =>
    `${userId}@${PLACEHOLDER_EMAIL_DOMAIN}`;

export const isPlaceholderEmail = (email: string): boolean =>
    email.toLowerCase().endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);
