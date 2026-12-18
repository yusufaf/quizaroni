import { useMutation, useQuery } from '@tanstack/react-query';
import { useSession } from 'shared/auth/session/SessionProvider';
import {
    FeedbackStatusResponseSchema,
    SendFeedbackResponseSchema,
} from 'shared/schemas';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';

export const FEEDBACK_STATUS_KEY = ['feedback', 'status'];

// Whether the server emails feedback to its operator (QZ_FEEDBACK_EMAIL).
// False while loading, after an error and when signed out, so a Feedback
// entry never appears for a message that would go nowhere.
export const useFeedbackEnabled = (): boolean => {
    const { isAuthenticated } = useSession();
    const { data } = useQuery({
        queryKey: FEEDBACK_STATUS_KEY,
        queryFn: async () => {
            const body = await fetchJson(`${BASE_API_URL}/feedback/status`, {
                credentials: 'same-origin',
            });
            return validate({
                schema: FeedbackStatusResponseSchema,
                data: body,
                type: 'response',
                context: 'FeedbackStatus',
                reThrow: true,
            });
        },
        enabled: isAuthenticated,
        retry: false,
        staleTime: 5 * 60_000,
    });
    return data?.enabled === true;
};

export const useSendFeedback = () =>
    useMutation({
        mutationFn: async (message: string) => {
            const data = await fetchJson(`${BASE_API_URL}/feedback`, {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify({ message }),
            });
            return validate({
                schema: SendFeedbackResponseSchema,
                data,
                type: 'response',
                context: 'SendFeedback',
                reThrow: true,
            });
        },
    });
