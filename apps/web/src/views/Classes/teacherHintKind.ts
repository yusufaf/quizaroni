import type { TeacherStatusResponse } from 'state/api/teacherAPI';

export type TeacherHintKind = 'pending' | 'turnOn' | 'ask';

// Which line, if any, the Classes page shows to someone who may teach.
export const teacherHintKind = (
    data: TeacherStatusResponse | undefined,
    isAdmin: boolean
): TeacherHintKind | null => {
    if (!data?.enabled) return null;
    // Missing from an older server, so only a definite no shows the hint: an
    // account a teacher made for a student must never see it.
    if (data.createdByTeacher !== false) return null;
    if (data.status === 'approved') return null;
    if (data.status === 'pending') return 'pending';
    // An admin's own request is approved at once.
    return data.policy === 'self_declared' || isAdmin ? 'turnOn' : 'ask';
};
