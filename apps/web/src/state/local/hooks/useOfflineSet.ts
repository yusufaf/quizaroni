import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { useSession } from 'shared/auth/session/SessionProvider';
import { HttpError } from 'state/api/apiClient';
import { offlineSetRepository } from '../repositories/OfflineSetRepository';

type ServerRead = Pick<
    UseQueryResult<unknown>,
    'data' | 'error' | 'failureCount' | 'failureReason' | 'errorUpdateCount'
>;

// Whether the server read of an owned set failed in a way a device copy can
// stand in for: no network or a server error, from the first failure on (not
// after the retries). A 4xx means the set is gone or not yours.
// errorUpdateCount, not isError: a refetch of a read with no data resets it
// to pending with no error, and the copy must stay on screen meanwhile.
export const canUseOfflineCopy = (read: ServerRead): boolean => {
    if (read.data !== undefined) return false;
    if (read.failureCount === 0 && read.errorUpdateCount === 0) return false;
    const failure = read.failureReason ?? read.error;
    return !(failure instanceof HttpError && failure.status < 500);
};

// The device copy of one of the caller's own sets, or null (#298). Its key
// sits outside ['studysets', …] so set invalidations never touch it.
export function useOfflineSet(studysetUUID: string, enabled: boolean) {
    const userId = useSession().user?.id ?? null;
    return useQuery({
        queryKey: ['offline-set', userId, studysetUUID],
        queryFn: async () => {
            const set = await offlineSetRepository.get(studysetUUID);
            return set && set.userUUID === userId ? set : null;
        },
        enabled: enabled && !!userId,
        networkMode: 'always',
    });
}
