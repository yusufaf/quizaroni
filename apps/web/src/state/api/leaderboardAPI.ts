import {
    keepPreviousData,
    useMutation,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import {
    type LeaderboardMetric,
    type LeaderboardPeriod,
    mondayOf,
} from '@quizaroni/shared-types';
import { useSession } from 'shared/auth/session/SessionProvider';
import { LeaderboardResponseSchema } from 'shared/schemas';
import { getDateKey } from 'shared/utilities/gamification';
import { validate } from 'shared/validation';
import {
    flushActivity,
    refreshActivityScope,
} from 'state/local/sync/activitySync';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';
import { classKey } from './classesAPI';

// Class leaderboards, behind the instance's QZ_LEADERBOARDS flag.

export type LeaderboardFilters = {
    metric: LeaderboardMetric;
    period: LeaderboardPeriod;
    // One of the class's sets, or all of them.
    studysetUUID: string | null;
};

const useUserId = () => useSession().user?.id ?? null;

const leaderboardUrl = (classId: string) =>
    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/leaderboard`;

// How long the board waits for this device's own study to reach the server.
const OWN_STUDY_WAIT_MS = 1500;

export const useLeaderboard = (
    classId: string,
    { metric, period, studysetUUID }: LeaderboardFilters
) => {
    const userId = useUserId();
    const week = mondayOf(getDateKey());
    return useQuery({
        // Under the class's own key, so refreshing the class refreshes this.
        queryKey: [
            ...classKey(userId, classId),
            'leaderboard',
            { metric, period, studysetUUID, week },
        ],
        queryFn: async () => {
            await Promise.race([
                flushActivity(),
                new Promise((resolve) =>
                    setTimeout(resolve, OWN_STUDY_WAIT_MS)
                ),
            ]);
            const params = new URLSearchParams({ metric, period });
            if (period === 'week') params.set('week', week);
            if (studysetUUID) params.set('set', studysetUUID);
            const { leaderboard } = validate({
                schema: LeaderboardResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/leaderboard?${params}`,
                    { credentials: 'same-origin' }
                ),
                type: 'response',
                context: 'Leaderboard',
                reThrow: true,
            });
            // The last board stays up while the next one loads, so it says
            // what its values measure.
            return { ...leaderboard, metric };
        },
        placeholderData: keepPreviousData,
        staleTime: 0,
    });
};

const useLeaderboardMutation = <TVars>(
    classId: string,
    path: string,
    body: (vars: TVars) => object
) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (vars: TVars) =>
            fetchJson(`${leaderboardUrl(classId)}/${path}`, {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify(body(vars)),
            }),
        // After a failure too: a teacher may have turned the board off.
        onSettled: () =>
            Promise.all([
                queryClient.invalidateQueries({
                    queryKey: classKey(userId, classId),
                }),
                // Study counts from now on, or no longer does.
                refreshActivityScope().catch(() => {}),
            ]),
    });
};

export const useJoinLeaderboard = (classId: string) =>
    useLeaderboardMutation<void>(classId, 'join', () => ({}));

export const useLeaveLeaderboard = (classId: string) =>
    useLeaderboardMutation<void>(classId, 'leave', () => ({}));

export const useSetLeaderboardEnabled = (classId: string) =>
    useLeaderboardMutation<boolean>(classId, 'enabled', (enabled) => ({
        enabled,
    }));
