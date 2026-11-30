import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import { useSession } from 'shared/auth/session/SessionProvider';
import {
    ClassesResponseSchema,
    ClassMembersResponseSchema,
    ClassResponseSchema,
    JoinClassResponseSchema,
    JoinPreviewResponseSchema,
} from 'shared/schemas';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';
import { useClassesEnabled } from './teacherAPI';

// Self-host classrooms, still behind the instance's QZ_CLASSES flag.

export type ClassSummary = z.infer<
    typeof ClassesResponseSchema
>['classes'][number];
export type ClassDetail = z.infer<typeof ClassResponseSchema>['class'];
export type ClassMember = z.infer<
    typeof ClassMembersResponseSchema
>['members'][number];
export type JoinPreview = z.infer<typeof JoinPreviewResponseSchema>;

// A prefix: every class query is cached per account.
const CLASSES_KEY = ['classes'];

const get = async <T>(
    url: string,
    schema: z.ZodType<T>,
    context: string
): Promise<T> =>
    validate({
        schema,
        data: await fetchJson(url, { credentials: 'same-origin' }),
        type: 'response',
        context,
        reThrow: true,
    });

const useUserId = () => useSession().user?.id ?? null;

// The list and detail queries wait for the classrooms flag. The members query
// runs only under a loaded class, and the join preview can't wait: signed-out
// visitors can't read the flag.
export const useClasses = () => {
    const { isAuthenticated, user } = useSession();
    const enabled = useClassesEnabled();
    return useQuery({
        queryKey: [...CLASSES_KEY, user?.id ?? null, 'list'],
        queryFn: async () =>
            (
                await get(
                    `${BASE_API_URL}/classes`,
                    ClassesResponseSchema,
                    'Classes'
                )
            ).classes,
        enabled: isAuthenticated && enabled,
    });
};

export const useClass = (classId: string) => {
    const userId = useUserId();
    const enabled = useClassesEnabled();
    return useQuery({
        queryKey: [...CLASSES_KEY, userId, 'class', classId],
        queryFn: async () =>
            (
                await get(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}`,
                    ClassResponseSchema,
                    'Class'
                )
            ).class,
        enabled,
        retry: false,
    });
};

export const useClassMembers = (classId: string, enabled: boolean) => {
    const userId = useUserId();
    return useQuery({
        queryKey: [...CLASSES_KEY, userId, 'members', classId],
        queryFn: async () =>
            (
                await get(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/members`,
                    ClassMembersResponseSchema,
                    'ClassMembers'
                )
            ).members,
        enabled,
    });
};

export const useCreateClass = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (name: string) => {
            const data = await fetchJson(`${BASE_API_URL}/classes`, {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify({ name }),
            });
            return validate({
                schema: ClassResponseSchema,
                data,
                type: 'response',
                context: 'CreateClass',
                reThrow: true,
            }).class;
        },
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: CLASSES_KEY }),
    });
};

// Every miss counts against the join limits, so never refetch on its own.
export const useJoinPreview = (code: string | null) => {
    const userId = useUserId();
    return useQuery({
        queryKey: [...CLASSES_KEY, userId, 'join', code],
        queryFn: () =>
            get(
                `${BASE_API_URL}/classes/join/${encodeURIComponent(code ?? '')}`,
                JoinPreviewResponseSchema,
                'JoinPreview'
            ),
        enabled: code !== null,
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: Infinity,
    });
};

export const useJoinClass = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (code: string) => {
            const data = await fetchJson(
                `${BASE_API_URL}/classes/join/${encodeURIComponent(code)}`,
                { ...(await getCommonPostRequestProps()), body: '{}' }
            );
            return validate({
                schema: JoinClassResponseSchema,
                data,
                type: 'response',
                context: 'JoinClass',
                reThrow: true,
            });
        },
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: CLASSES_KEY }),
    });
};
