import {
    infiniteQueryOptions,
    type QueryClient,
    queryOptions,
    useInfiniteQuery,
    useMutation,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import type {
    OwnPublicProfile,
    ProfileContent,
    PublicProfile,
} from '@quizaroni/shared-types';
import {
    OwnPublicProfileResponseSchema,
    ProfileSetsResponseSchema,
    PublicProfileResponseSchema,
} from 'shared/schemas';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
    isHttpStatus,
} from './apiClient';
import { EXPLORE_PAGE_SIZE } from './exploreAPI';

const PUBLIC_PROFILE_KEY = ['public-profile'];
const OWN_PROFILE_KEY = ['own-public-profile'];
const OWN_PROFILE_URL = `${BASE_API_URL}/public-profile`;

const publicUrl = (username: string) =>
    `${BASE_API_URL}/public/profiles/${encodeURIComponent(username)}`;

// The browser keeps showing the old picture while the address stays the same.
let avatarVersion = 0;

export const publicAvatarUrl = (username: string) =>
    `${publicUrl(username)}/avatar${avatarVersion ? `?v=${avatarVersion}` : ''}`;

// A profile that isn't there won't be there a second later either.
const retry = (failures: number, error: unknown) =>
    failures < 2 && !isHttpStatus(error, 404);

// Public routes: no cookies.
const publicGet = (signal: AbortSignal): RequestInit => ({
    method: 'GET',
    credentials: 'omit',
    signal,
});

export const usePublicProfile = (username: string) =>
    useQuery({
        queryKey: [...PUBLIC_PROFILE_KEY, username.toLowerCase()],
        queryFn: async ({ signal }) =>
            validate({
                schema: PublicProfileResponseSchema,
                data: await fetchJson(publicUrl(username), publicGet(signal)),
                type: 'response',
                context: 'PublicProfile',
                reThrow: true,
            }).profile as PublicProfile,
        retry,
    });

/** The sets below the trophy case, a page per Load more. */
export const useProfileSets = (username: string) =>
    useInfiniteQuery(
        infiniteQueryOptions({
            queryKey: [...PUBLIC_PROFILE_KEY, username.toLowerCase(), 'sets'],
            queryFn: async ({ pageParam, signal }) => {
                const params = new URLSearchParams({
                    limit: String(EXPLORE_PAGE_SIZE),
                });
                if (pageParam) params.set('cursor', pageParam);
                return validate({
                    schema: ProfileSetsResponseSchema,
                    data: await fetchJson(
                        `${publicUrl(username)}/sets?${params}`,
                        publicGet(signal)
                    ),
                    type: 'response',
                    context: 'ProfileSets',
                    reThrow: true,
                });
            },
            initialPageParam: null as string | null,
            getNextPageParam: (last) => last.nextCursor,
            retry,
        })
    );

const parseOwn = (data: unknown): OwnPublicProfile =>
    validate({
        schema: OwnPublicProfileResponseSchema,
        data,
        type: 'response',
        context: 'OwnPublicProfile',
        reThrow: true,
    }).profile as OwnPublicProfile;

const ownProfileOptions = queryOptions({
    queryKey: OWN_PROFILE_KEY,
    queryFn: async () =>
        parseOwn(
            await fetchJson(OWN_PROFILE_URL, { credentials: 'same-origin' })
        ),
    staleTime: 60_000,
});

export const useOwnPublicProfile = ({
    enabled = true,
}: { enabled?: boolean } = {}) => useQuery({ ...ownProfileOptions, enabled });

// Explore and set pages link the author's name only while the profile is on.
const PUBLIC_KEYS = [
    PUBLIC_PROFILE_KEY,
    ['explore-feed'],
    ['explore-featured'],
    ['public-studyset'],
];

/** After a change to what a profile shows, or to whether it can be on. */
export const refreshPublicProfile = (queryClient: QueryClient) => {
    for (const queryKey of [OWN_PROFILE_KEY, ...PUBLIC_KEYS]) {
        void queryClient.invalidateQueries({ queryKey });
    }
};

/** After this account's picture changed. */
export const refreshPublicAvatar = (queryClient: QueryClient) => {
    avatarVersion += 1;
    refreshPublicProfile(queryClient);
};

export type ProfileDraft = ProfileContent & { pinnedSets: string[] };

const useOwnProfileMutation = <T>(
    send: (input: T) => { path: string; method?: string; body: unknown }
) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (input: T) => {
            const { path, method = 'POST', body } = send(input);
            return parseOwn(
                await fetchJson(`${OWN_PROFILE_URL}${path}`, {
                    ...(await getCommonPostRequestProps()),
                    method,
                    body: JSON.stringify(body),
                })
            );
        },
        onSuccess: (profile) => {
            queryClient.setQueryData(OWN_PROFILE_KEY, profile);
            for (const queryKey of PUBLIC_KEYS) {
                void queryClient.invalidateQueries({ queryKey });
            }
        },
    });
};

/** `turnOn` saves and goes public in one step. */
export const useSavePublicProfile = () =>
    useOwnProfileMutation(
        ({ draft, turnOn }: { draft: ProfileDraft; turnOn: boolean }) =>
            turnOn
                ? { path: '/turn-on', body: draft }
                : { path: '', method: 'PUT', body: draft }
    );

export const useTurnOffPublicProfile = () =>
    useOwnProfileMutation(() => ({ path: '/turn-off', body: {} }));
