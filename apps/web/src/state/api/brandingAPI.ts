import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import { BrandingSchema } from 'shared/schemas';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';

// The organization running this server: its name and logo, set by the admin.

export type Branding = z.infer<typeof BrandingSchema>;

/** `logo` is bare base64. Leave it out to keep the current one, null removes it. */
export type BrandingUpdate = { name: string; logo?: string | null };

export const BRANDING_KEY = ['instance', 'branding'];
export const BRANDING_STORAGE_KEY = 'quizaroni.branding';

const NO_BRANDING: Branding = { name: null, logo: null };

// Storage can be full, blocked or edited by hand; branding is never worth an
// error.
const readCached = (): Branding | undefined => {
    try {
        const raw = localStorage.getItem(BRANDING_STORAGE_KEY);
        if (raw === null) return undefined;
        return BrandingSchema.safeParse(JSON.parse(raw)).data;
    } catch {
        return undefined;
    }
};

const writeCached = (branding: Branding) => {
    try {
        localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(branding));
    } catch {
        // The next visit asks the server again.
    }
};

const parseBranding = (data: unknown): Branding =>
    validate({
        schema: BrandingSchema,
        data,
        type: 'response',
        context: 'Branding',
        reThrow: true,
    });

const useBrandingQuery = (refetchOnMount: true | 'always' = true) =>
    useQuery({
        queryKey: BRANDING_KEY,
        queryFn: async () => {
            const branding = parseBranding(
                await fetchJson(`${BASE_API_URL}/instance/branding`, {
                    credentials: 'same-origin',
                })
            );
            writeCached(branding);
            return branding;
        },
        retry: false,
        // The last answer, so the header doesn't jump and works offline. Dated
        // 0, or React Query would count it as fresh and not ask the server.
        initialData: readCached,
        initialDataUpdatedAt: 0,
        refetchOnMount,
    });

/** Empty while unknown, and on servers that have none. */
export const useBranding = (): Branding =>
    useBrandingQuery().data ?? NO_BRANDING;

/**
 * For editing: always asks the server first. The header's copy may be old, and
 * saving it back would undo someone's change.
 */
export const useBrandingToEdit = () => useBrandingQuery('always');

export const useUpdateBranding = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (update: BrandingUpdate) =>
            parseBranding(
                await fetchJson(`${BASE_API_URL}/admin/branding`, {
                    ...(await getCommonPostRequestProps()),
                    method: 'PUT',
                    body: JSON.stringify(update),
                })
            ),
        onSuccess: async (branding) => {
            // A read that started before the save would put the old one back.
            await queryClient.cancelQueries({ queryKey: BRANDING_KEY });
            writeCached(branding);
            queryClient.setQueryData(BRANDING_KEY, branding);
        },
    });
};
