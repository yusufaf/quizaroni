import { describe, expect, test } from 'bun:test';
import { placeholderEmail } from '../users/placeholder-email';
import { FEEDBACK_SUBJECT, feedbackMessage } from './message';

const OPS = 'ops@example.org';

function messageFor(o: Partial<Parameters<typeof feedbackMessage>[0]> = {}) {
    return feedbackMessage({
        to: OPS,
        userId: 'user-1',
        name: 'Ada Lovelace',
        email: 'Ada@Example.com',
        emailVerified: true,
        message: 'The timer is too fast.',
        at: new Date('2026-12-17T09:30:15.123Z'),
        publicUrl: 'https://quiz.example.org',
        version: '0.9.0',
        ...o,
    });
}

describe('feedbackMessage', () => {
    test('has a constant subject, a Reply-To and the details in the body', () => {
        const m = messageFor();
        expect(m.to).toBe(OPS);
        expect(m.subject).toBe(FEEDBACK_SUBJECT);
        expect(m.replyTo).toBe('ada@example.com');
        expect(m.text.split('\n')).toEqual([
            'Feedback from a user of the Quizaroni server at https://quiz.example.org:',
            '',
            'The timer is too fast.',
            '',
            '---',
            'Name: Ada Lovelace',
            'Email: Ada@Example.com',
            'Account id: user-1',
            'Server version: 0.9.0',
            'Time: 2026-12-17T09:30:15.123Z',
            '',
            'Reply to this email to answer them.',
            'You get this email because QZ_FEEDBACK_EMAIL is set on this server.',
        ]);
    });

    test('marks an unverified address', () => {
        const m = messageFor({ emailVerified: false });
        expect(m.replyTo).toBe('ada@example.com');
        expect(m.text).toContain('Email: Ada@Example.com (not verified)');
    });

    test('a teacher-created account gets no Reply-To', () => {
        const m = messageFor({
            email: placeholderEmail('user-1'),
            emailVerified: false,
        });
        expect(m.replyTo).toBeUndefined();
        expect(m.text).toContain(
            'Email: none (a teacher created this account)'
        );
        expect(m.text).not.toContain('Reply to this email');
        expect(m.text).not.toContain('student.quizaroni.invalid');
    });

    test('keeps the name on one line', () => {
        const m = messageFor({ name: 'Ada\r\nBcc: x@example.org' });
        expect(m.text).toContain('Name: Ada  Bcc: x@example.org');
        expect(m.text.split('\n')).not.toContain('Bcc: x@example.org');
    });

    test('keeps a multi-line message and normalizes its line breaks', () => {
        const m = messageFor({ message: 'First line\r\nSecond line\rThird' });
        expect(m.text).toContain('First line\nSecond line\nThird\n\n---');
        expect(m.text).not.toContain('\r');
    });
});
