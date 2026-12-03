import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import { useSession } from 'shared/auth/session/SessionProvider';
import {
    ClassesResponseSchema,
    ClassMembersResponseSchema,
    ClassResponseSchema,
    ClassSetsResponseSchema,
    ClassStudysetResponseSchema,
    JoinClassResponseSchema,
    JoinPreviewResponseSchema,
} from 'shared/schemas';
import type { Studyset } from 'shared/types';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
    isHttpStatus,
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
export type ClassSetSummary = z.infer<
    typeof ClassSetsResponseSchema
>['sets'][number];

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

const classSetsKey = (userId: string | null, classId: string) => [
    ...CLASSES_KEY,
    userId,
    'sets',
    classId,
];

export const useClassSets = (classId: string) => {
    const userId = useUserId();
    return useQuery({
        queryKey: classSetsKey(userId, classId),
        queryFn: async () =>
            (
                await get(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/sets`,
                    ClassSetsResponseSchema,
                    'ClassSets'
                )
            ).sets,
    });
};

export const useAddClassSets = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (studysetUUIDs: string[]) => {
            const data = await fetchJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/sets`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUIDs }),
                }
            );
            return validate({
                schema: ClassSetsResponseSchema,
                data,
                type: 'response',
                context: 'AddClassSets',
                reThrow: true,
            }).sets;
        },
        onSuccess: (sets) =>
            queryClient.setQueryData(classSetsKey(userId, classId), sets),
    });
};

export const useRemoveClassSet = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (studysetUUID: string) =>
            fetchJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/sets/${encodeURIComponent(studysetUUID)}`,
                { ...(await getCommonPostRequestProps()), method: 'DELETE' }
            ),
        onSuccess: () =>
            queryClient.invalidateQueries({
                queryKey: classSetsKey(userId, classId),
            }),
    });
};

// The read a class member uses. Null when the set isn't shared with any of
// the caller's classes (or is only public); other failures throw.
export async function fetchClassStudyset(
    studysetUUID: string
): Promise<Studyset | null> {
    try {
        return validate({
            schema: ClassStudysetResponseSchema,
            data: await fetchJson(
                `${BASE_API_URL}/classes/studysets/${encodeURIComponent(studysetUUID)}`,
                { credentials: 'same-origin' }
            ),
            type: 'response',
            context: 'ClassStudyset',
            reThrow: true,
        }).studyset;
    } catch (error) {
        if (isHttpStatus(error, 404)) return null;
        throw error;
    }
}

// Removing, promoting and transferring keep the caller in the class, so the
// class queries refetch as usual.
export const useRemoveMember = (classId: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (userId: string) =>
            fetchJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/members/${encodeURIComponent(userId)}`,
                {
                    ...(await getCommonPostRequestProps()),
                    method: 'DELETE',
                }
            ),
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: CLASSES_KEY }),
    });
};

export const useSetMemberRole = (classId: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
            userId,
            role,
        }: {
            userId: string;
            role: 'co_teacher' | 'student';
        }) =>
            fetchJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/members/${encodeURIComponent(userId)}/role`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ role }),
                }
            ),
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: CLASSES_KEY }),
    });
};

export const useTransferClass = (classId: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (userId: string) =>
            fetchJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/transfer`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ userId }),
                }
            ),
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: CLASSES_KEY }),
    });
};

// After leaving, this class 404s. Mark the class queries stale without
// refetching, so the page doesn't render NotFound before the caller
// navigates away; the class list refetches when it mounts.
export const useLeaveClass = (classId: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => {
            try {
                await fetchJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/leave`,
                    {
                        ...(await getCommonPostRequestProps()),
                        body: '{}',
                    }
                );
            } catch (error) {
                // Already out of the class (removed in another tab, say), so
                // there is nothing left to leave.
                if (!isHttpStatus(error, 404)) throw error;
            }
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({
                queryKey: CLASSES_KEY,
                refetchType: 'none',
            });
        },
    });
};
