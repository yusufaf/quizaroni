import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    SOCIAL_PROVIDERS,
    type SocialProvider,
} from 'shared/auth/session/providers';
import { AuthProvidersResponseSchema } from 'shared/schemas';
import { validate } from 'shared/validation';
import { BASE_API_URL, fetchJson } from './apiClient';

export const AUTH_PROVIDERS_KEY = ['auth', 'providers'];

export type AgeCheckStatus = 'off' | 'needed' | 'passed' | 'failed';

export type AuthProviders = {
    providers: SocialProvider[];
    registrationOpen: boolean;
    ageCheck: AgeCheckStatus;
    oidcName?: string;
    /** OIDC creates accounts even while registration is closed. */
    oidcSignUp?: boolean;
};

const useProvidersQuery = () =>
    useQuery({
        queryKey: AUTH_PROVIDERS_KEY,
        queryFn: async (): Promise<AuthProviders> => {
            const body = await fetchJson(`${BASE_API_URL}/auth/providers`, {
                credentials: 'same-origin',
            });
            const parsed = validate({
                schema: AuthProvidersResponseSchema,
                data: body,
                type: 'response',
                context: 'AuthProviders',
                reThrow: true,
            });
            return {
                ...parsed,
                providers: SOCIAL_PROVIDERS.filter((id) =>
                    parsed.providers.includes(id)
                ),
            };
        },
        retry: false,
        staleTime: 60_000,
    });

// The sign-in methods the server offers besides email and password.
// undefined while loading and on failure, so the forms simply show no extra
// buttons.
export const useAuthProviders = (): AuthProviders | undefined =>
    useProvidersQuery().data;

// Whether to offer a visitor an account: not on an invite-only server, nor
// after the age check has turned them down.
export const useCanSignUp = (): boolean => {
    const providers = useAuthProviders();
    return (
        providers?.registrationOpen === true && providers.ageCheck !== 'failed'
    );
};

// Whether sign-up must ask for a birth month and year first. A failed request
// counts as off: the form shows, and the server still refuses.
export const useAgeCheck = (): {
    status: 'loading' | AgeCheckStatus;
    record: (passed: boolean) => Promise<void>;
    refresh: () => Promise<void>;
} => {
    const queryClient = useQueryClient();
    const { data, isLoading, isFetchedAfterMount } = useProvidersQuery();
    return {
        // After a failure, the form's own use of this query fetches again.
        // Counting that as loading would unmount the form and loop forever.
        status:
            isLoading && !isFetchedAfterMount
                ? 'loading'
                : (data?.ageCheck ?? 'off'),
        record: async (passed) => {
            await queryClient.cancelQueries({ queryKey: AUTH_PROVIDERS_KEY });
            queryClient.setQueryData<AuthProviders>(
                AUTH_PROVIDERS_KEY,
                (old) => old && { ...old, ageCheck: passed ? 'passed' : 'failed' }
            );
        },
        refresh: () =>
            queryClient.invalidateQueries({ queryKey: AUTH_PROVIDERS_KEY }),
    };
};
