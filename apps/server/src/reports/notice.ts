import type {
    ProfileReportReason,
    ReportReason,
} from '@quizaroni/shared-types';
import { cappedNotices, type NoticeLimit } from '../mail/capped-notices';
import type { Mailer } from '../mail/mailer';
import { oneLine } from '../mail/signup-notice';

export const REPORT_NOTICE_SUBJECT = 'A study set was reported on Quizaroni';
export const PROFILE_REPORT_NOTICE_SUBJECT =
    'A public profile was reported on Quizaroni';
// Bounds the operator's inbox when many things are reported at once.
export const REPORT_NOTICE_LIMIT = { windowMs: 60 * 60_000, max: 30 };

const REASON_LABELS: Record<ReportReason | ProfileReportReason, string> = {
    spam: 'Spam or advertising',
    offensive: 'Hateful, violent or sexual content',
    personal: "Shares someone's personal information",
    copyright: 'Copyright infringement',
    impersonation: 'Pretends to be someone else',
    other: 'Something else',
};

type ReportEvent = {
    studysetUUID: string;
    /** What opened it, in /view/<ref>: its id or its share link's token. */
    ref: string;
    title: string;
    reason: ReportReason;
    details: string | null;
};

export function reportNoticeMessage(
    o: ReportEvent & { to: string; publicUrl: string; at: Date }
): { to: string; subject: string; text: string } {
    return {
        to: o.to,
        subject: REPORT_NOTICE_SUBJECT,
        text: [
            `A study set was reported on the Quizaroni server at ${o.publicUrl}.`,
            '',
            `Title: ${oneLine(o.title).trim() || '(untitled)'}`,
            `Link: ${o.publicUrl}/view/${o.ref}`,
            // Still finds the set once its owner turns the share link off.
            `Study set id: ${o.studysetUUID}`,
            `Reason: ${REASON_LABELS[o.reason]}`,
            ...(o.details === null ? [] : [`Details: ${oneLine(o.details)}`]),
            `Time: ${o.at.toISOString()}`,
            '',
            `Review it on the admin page: ${o.publicUrl}/admin`,
            'More reports on this set send no email until you hide it, unpublish it or dismiss its reports.',
            '',
            'You get this email because QZ_REPORT_NOTIFY_EMAIL is set on this server.',
        ].join('\n'),
    };
}

type ProfileReportEvent = {
    /** As it was when reported. */
    username: string;
    about: string;
    reason: ProfileReportReason;
    details: string | null;
};

export function profileReportNoticeMessage(
    o: ProfileReportEvent & { to: string; publicUrl: string; at: Date }
): { to: string; subject: string; text: string } {
    return {
        to: o.to,
        subject: PROFILE_REPORT_NOTICE_SUBJECT,
        text: [
            `A public profile was reported on the Quizaroni server at ${o.publicUrl}.`,
            '',
            `Username: ${o.username}`,
            `Link: ${o.publicUrl}/u/${o.username}`,
            `About me: ${oneLine(o.about).trim() || '(empty)'}`,
            `Reason: ${REASON_LABELS[o.reason]}`,
            ...(o.details === null ? [] : [`Details: ${oneLine(o.details)}`]),
            `Time: ${o.at.toISOString()}`,
            '',
            `Review it on the admin page: ${o.publicUrl}/admin`,
            'More reports on this profile send no email until you take it down, remove the username or dismiss its reports.',
            '',
            'You get this email because QZ_REPORT_NOTIFY_EMAIL is set on this server.',
        ].join('\n'),
    };
}

// One cap for both kinds: it's the same inbox.
export const createReportNotifier = (o: {
    mailer: Mailer;
    to: string;
    publicUrl: () => string;
    limit?: NoticeLimit;
}) =>
    cappedNotices<ReportEvent | ProfileReportEvent>({
        mailer: o.mailer,
        label: 'report notice',
        limit: o.limit ?? REPORT_NOTICE_LIMIT,
        message: (event) => {
            const extra = {
                to: o.to,
                publicUrl: o.publicUrl(),
                at: new Date(),
            };
            return 'username' in event
                ? profileReportNoticeMessage({ ...event, ...extra })
                : reportNoticeMessage({ ...event, ...extra });
        },
    });
