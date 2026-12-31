import { cappedNotices, type NoticeLimit } from '../mail/capped-notices';
import type { Mailer } from '../mail/mailer';

export const IMAGE_REPORT_NOTICE_SUBJECT = 'An image was reported on Quizaroni';
// Its own limit, so image reports can't use up the one for study sets.
export const IMAGE_REPORT_NOTICE_LIMIT = { windowMs: 60 * 60_000, max: 30 };

export const commonsPageUrl = (pageId: number) =>
    `https://commons.wikimedia.org/?curid=${pageId}`;

export const createImageReportNotifier = (o: {
    mailer: Mailer;
    to: string;
    publicUrl: () => string;
    limit?: NoticeLimit;
}) =>
    cappedNotices<{ pageId: number }>({
        mailer: o.mailer,
        label: 'image report notice',
        limit: o.limit ?? IMAGE_REPORT_NOTICE_LIMIT,
        message: ({ pageId }) => ({
            to: o.to,
            subject: IMAGE_REPORT_NOTICE_SUBJECT,
            text: [
                `An image from image search was reported on the Quizaroni server at ${o.publicUrl()}.`,
                '',
                `The image, which may be explicit: ${commonsPageUrl(pageId)}`,
                `Time: ${new Date().toISOString()}`,
                '',
                'It is now hidden from image search on this server.',
                `Keep it hidden or show it again on the admin page: ${o.publicUrl()}/admin`,
                'More reports on this image send no email.',
                '',
                'You get this email because QZ_REPORT_NOTIFY_EMAIL is set on this server.',
            ].join('\n'),
        }),
    });
