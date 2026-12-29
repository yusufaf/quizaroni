import { formatJoinCode } from '@quizaroni/shared-types';
import type { ClassDetail } from 'state/api/classesAPI';

type JoinFields = Pick<
    ClassDetail,
    'joinCode' | 'joinCodeEnabled' | 'joinCodeExpiresAt'
>;

// What a class's join code looks like and whether it works at `now`.
export const joinCodeInfo = (cls: JoinFields, now = Date.now()) => {
    const code = cls.joinCode ?? '';
    const shown = formatJoinCode(code);
    const expiresAt =
        cls.joinCodeExpiresAt === null ? null : new Date(cls.joinCodeExpiresAt);
    const expired = expiresAt !== null && expiresAt.getTime() <= now;
    const enabled = cls.joinCodeEnabled !== false;
    return {
        shown,
        joinUrl: new URL(`/join/${code}`, window.location.origin).href,
        // For reading and typing; the join page accepts the hyphen.
        address: `${window.location.host}/join/${shown}`,
        expiresAt,
        expired,
        enabled,
        closed: !enabled || expired,
    };
};
