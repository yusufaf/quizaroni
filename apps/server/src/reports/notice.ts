import type { ReportReason } from '@quizaroni/shared-types';
import { FixedWindowLimiter } from '../http/rate-limit';
import type { Mailer } from '../mail/mailer';
import { oneLine } from '../mail/signup-notice';

export const REPORT_NOTICE_SUBJECT = 'A study set was reported on Quizaroni';
// Bounds the operator's inbox when many sets are reported at once.
export const REPORT_NOTICE_LIMIT = { windowMs: 60 * 60_000, max: 30 };

const TOTAL_KEY = 'all';

const REASON_LABELS: Record<ReportReason, string> = {
    spam: 'Spam or advertising',
    offensive: 'Hateful, violent or sexual content',
    personal: "Shares someone's personal information",
    copyright: 'Copyright infringement',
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

export function createReportNotifier(o: {
    mailer: Mailer;
    to: string;
    publicUrl: () => string;
    limit?: { windowMs: number; max: number };
}): (event: ReportEvent) => void {
    const { windowMs, max } = o.limit ?? REPORT_NOTICE_LIMIT;
    const limiter = new FixedWindowLimiter({ windowMs, max });
    let warned = false;

    return (event) => {
        if (!limiter.take(TOTAL_KEY).ok) {
            if (!warned) {
                console.warn(
                    `Report notices are capped at ${max} per ${Math.round(windowMs / 60_000)} minutes; dropping the rest until the window passes.`
                );
            }
            warned = true;
            return;
        }
        warned = false;
        o.mailer.notify({
            ...reportNoticeMessage({
                ...event,
                to: o.to,
                publicUrl: o.publicUrl(),
                at: new Date(),
            }),
            label: 'report notice',
        });
    };
}
