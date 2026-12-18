import { normalizeEmail } from '../config';
import { oneLine } from '../mail/signup-notice';
import { isPlaceholderEmail } from '../users/placeholder-email';

export const FEEDBACK_SUBJECT = 'New feedback on Quizaroni';

export function feedbackMessage(o: {
    to: string;
    userId: string;
    name: string;
    email: string;
    emailVerified: boolean;
    message: string;
    at: Date;
    publicUrl: string;
    version: string;
}): { to: string; subject: string; text: string; replyTo?: string } {
    const placeholder = isPlaceholderEmail(o.email);
    const replyTo = placeholder ? undefined : normalizeEmail(o.email);
    const emailLine = placeholder
        ? 'Email: none (a teacher created this account)'
        : `Email: ${oneLine(o.email)}${o.emailVerified ? '' : ' (not verified)'}`;
    return {
        to: o.to,
        subject: FEEDBACK_SUBJECT,
        text: [
            `Feedback from a user of the Quizaroni server at ${o.publicUrl}:`,
            '',
            o.message.replace(/\r\n?/g, '\n'),
            '',
            '---',
            `Name: ${oneLine(o.name)}`,
            emailLine,
            `Account id: ${o.userId}`,
            `Server version: ${o.version}`,
            `Time: ${o.at.toISOString()}`,
            '',
            ...(replyTo ? ['Reply to this email to answer them.'] : []),
            'You get this email because QZ_FEEDBACK_EMAIL is set on this server.',
        ].join('\n'),
        ...(replyTo ? { replyTo } : {}),
    };
}
