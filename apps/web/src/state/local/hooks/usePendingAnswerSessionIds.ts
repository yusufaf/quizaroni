import { useQuery } from '@tanstack/react-query';
import { pendingAnswerSessionIds } from '../answerQueue';

// Read afresh on every mount: an older mount's ids would miss sessions
// queued since.
export function usePendingAnswerSessionIds(assignmentId: string) {
    return useQuery({
        queryKey: ['answer-queue', 'pending', assignmentId],
        queryFn: () => pendingAnswerSessionIds(assignmentId),
        networkMode: 'always',
        staleTime: 0,
        gcTime: 0,
        refetchOnMount: 'always',
    });
}
