import { useQuery } from '@tanstack/react-query';
import { PublishStatusResponseSchema } from 'shared/schemas';
import { validate } from 'shared/validation';
import { BASE_API_URL, fetchJson } from './apiClient';

export const PUBLISH_STATUS_KEY = ['publish', 'status'];

// Whether the server lets users publish to Explore (QZ_PUBLISH). True or false
// only from a successful answer: a failed request (a 502 during a deploy)
// mustn't read as "turned off". undefined while loading or after an error.
export const usePublishEnabled = (): boolean | undefined => {
    const { data } = useQuery({
        queryKey: PUBLISH_STATUS_KEY,
        queryFn: async () => {
            const body = await fetchJson(
                `${BASE_API_URL}/public/publish-status`,
                {
                    credentials: 'same-origin',
                }
            );
            return validate({
                schema: PublishStatusResponseSchema,
                data: body,
                type: 'response',
                context: 'PublishStatus',
                reThrow: true,
            });
        },
        retry: false,
        staleTime: 5 * 60_000,
    });
    // Keeps the last good answer when a background refetch fails.
    return data ? data.enabled : undefined;
};
