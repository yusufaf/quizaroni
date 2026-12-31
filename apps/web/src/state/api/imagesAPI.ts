import {
    type InfiniteData,
    useInfiniteQuery,
    useMutation,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import type { z } from 'zod';
import {
    ImageSearchPageSchema,
    ImageStatusResponseSchema,
    ReportImageResponseSchema,
} from 'shared/schemas';
import type { CardFileMetadata, UUID } from 'shared/types';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';

/** Whether this server lets people search for free images. */
export const useImageSearchEnabled = (): boolean => {
    const { data } = useQuery({
        queryKey: ['images', 'status'],
        queryFn: async () =>
            validate({
                schema: ImageStatusResponseSchema,
                data: await fetchJson(`${BASE_API_URL}/images/status`, {
                    credentials: 'same-origin',
                }),
                type: 'response',
                context: 'ImageStatus',
                reThrow: true,
            }),
        retry: false,
        staleTime: 5 * 60_000,
    });
    return data?.enabled === true;
};

/** Searches once per submitted text; nothing is sent while it's empty. */
export const useImageSearch = (search: string, animated: boolean) =>
    useInfiniteQuery({
        queryKey: ['images', 'search', search, animated],
        queryFn: async ({ pageParam, signal }) => {
            const params = new URLSearchParams({ q: search });
            if (pageParam) params.set('cursor', pageParam);
            if (animated) params.set('animated', '1');
            return validate({
                schema: ImageSearchPageSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/images/search?${params}`,
                    { credentials: 'same-origin', signal }
                ),
                type: 'response',
                context: 'ImageSearch',
                reThrow: true,
            });
        },
        initialPageParam: '',
        getNextPageParam: (page) => page.nextCursor,
        enabled: search !== '',
        // The server already tries again. Every search uses a shared budget, so
        // only the user starts another one.
        retry: false,
        staleTime: Infinity,
        refetchOnReconnect: false,
        // Fail when offline, so the dialog can say so, instead of waiting.
        networkMode: 'always',
    });

type SearchData = InfiniteData<z.infer<typeof ImageSearchPageSchema>, string>;

/** Hides an image from search on this server until an admin decides. */
export const useReportImage = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (pageId: number) =>
            validate({
                schema: ReportImageResponseSchema,
                data: await fetchJson(`${BASE_API_URL}/images/report`, {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ pageId }),
                }),
                type: 'response',
                context: 'ReportImage',
                reThrow: true,
            }),
        // Fail when offline, so the dialog can say so, instead of waiting.
        networkMode: 'always',
        // Searches never refetch, so take it out of the ones already done.
        onSuccess: async ({ status }, pageId) => {
            if (status === 'allowed') return;
            // A page still loading would put back the ones it started from.
            await queryClient.cancelQueries({
                queryKey: ['images', 'search'],
            });
            queryClient.setQueriesData<SearchData>(
                { queryKey: ['images', 'search'] },
                (data) =>
                    data && {
                        ...data,
                        pages: data.pages.map((page) =>
                            page.images.some((i) => i.pageId === pageId)
                                ? {
                                      ...page,
                                      images: page.images.filter(
                                          (i) => i.pageId !== pageId
                                      ),
                                      hidden: true,
                                  }
                                : page
                        ),
                    }
            );
        },
    });
};

type ImportImageProps = {
    pageId: number;
    /** The same for every try at one choice, so it's stored once. */
    importId: UUID;
    studysetUUID: UUID;
    cardUUID: UUID;
    association: 'term' | 'definition';
};

export const importImage = async (
    props: ImportImageProps
): Promise<CardFileMetadata & { attached?: boolean }> =>
    fetchJson(`${BASE_API_URL}/images/import`, {
        body: JSON.stringify(props),
        ...(await getCommonPostRequestProps()),
    });
