import { createContext, useContext } from 'react';
import type { AssignmentStudySettings } from '@quizaroni/shared-types';
import type { StudySessionSettings } from 'shared/types';

export type AssignmentSession = {
    assignmentId: string;
    settings: AssignmentStudySettings;
    // The session settings the teacher forces.
    overrides: Partial<StudySessionSettings>;
    // null when the teacher set no limit.
    attemptsLeft: number | null;
};

export const AssignmentSessionContext = createContext<AssignmentSession | null>(
    null
);

// Null outside an assignment session, so personal study is unaffected.
export const useAssignmentSession = (): AssignmentSession | null =>
    useContext(AssignmentSessionContext);
