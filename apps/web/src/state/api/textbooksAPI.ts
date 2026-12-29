import { useQuery } from '@tanstack/react-query';
import {
    TextbookListSchema,
    TextbookSchema,
    TextbookStatusResponseSchema,
} from 'shared/schemas';
import { validate } from 'shared/validation';
import { BASE_API_URL, fetchJson } from './apiClient';

const CREDENTIALS = { credentials: 'same-origin' } as const;

/** Whether this server offers sets from open textbooks. */
export const useTextbooksEnabled = (): boolean => {
    const { data } = useQuery({
        queryKey: ['textbooks', 'status'],
        queryFn: async () =>
            validate({
                schema: TextbookStatusResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/textbooks/status`,
                    CREDENTIALS
                ),
                type: 'response',
                context: 'TextbookStatus',
                reThrow: true,
            }),
        retry: false,
        staleTime: 5 * 60_000,
    });
    return data?.enabled === true;
};

export const useTextbooks = () =>
    useQuery({
        queryKey: ['textbooks', 'list'],
        queryFn: async ({ signal }) =>
            validate({
                schema: TextbookListSchema,
                data: await fetchJson(`${BASE_API_URL}/textbooks`, {
                    ...CREDENTIALS,
                    signal,
                }),
                type: 'response',
                context: 'Textbooks',
                reThrow: true,
            }),
        // The page has its own Retry.
        retry: false,
    });

export const useTextbook = (
    slug: string,
    { enabled = true }: { enabled?: boolean } = {}
) =>
    useQuery({
        enabled,
        // A set's page and its reviews ask for the book too.
        staleTime: 5 * 60_000,
        queryKey: ['textbooks', 'book', slug],
        queryFn: async ({ signal }) =>
            validate({
                schema: TextbookSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/textbooks/${encodeURIComponent(slug)}`,
                    { ...CREDENTIALS, signal }
                ),
                type: 'response',
                context: 'Textbook',
                reThrow: true,
            }),
        retry: false,
    });
