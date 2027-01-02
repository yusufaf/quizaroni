import type { Problem } from './backups';

type Mail = { to: string; subject: string; text: string };

// /profile is the address of Settings before 0.14.0. Right after an upgrade a
// browser can still run the older web app, which doesn't know /settings.
export const accountTab = (publicUrl: string) =>
    `${publicUrl}/profile?tab=Account`;

export function connectedMessage(o: { to: string; publicUrl: string }): Mail {
    return {
        to: o.to,
        subject: 'Google Drive backup is on for your Quizaroni account',
        text: [
            'Your Quizaroni study sets will now be backed up to Google Drive every week.',
            '',
            "If you didn't do this, someone else may have access to your account. Change your password: that also stops the backup.",
            '',
            `Backup settings: ${accountTab(o.publicUrl)}`,
        ].join('\n'),
    };
}

const PROBLEMS: Record<Problem, string> = {
    reconnect:
        'Quizaroni no longer has access to your Google Drive. This happens after you change your Quizaroni password or remove the access at Google. Connect Google Drive again to go on.',
    drive_full:
        'Your Google Drive is full. Free up some space, and the backup will go on by itself.',
    too_large:
        'Your study sets are over 100 MB, which is too large to restore from one file. Delete sets you no longer need.',
    stale: 'There has been no successful backup for two weeks. Quizaroni keeps trying.',
};

export function problemMessage(o: {
    to: string;
    problem: Problem;
    publicUrl: string;
}): Mail {
    return {
        to: o.to,
        subject: 'Your Quizaroni backup to Google Drive has stopped',
        text: [
            "Your study sets aren't being backed up to Google Drive right now.",
            '',
            PROBLEMS[o.problem],
            '',
            `Backup settings: ${accountTab(o.publicUrl)}`,
        ].join('\n'),
    };
}
