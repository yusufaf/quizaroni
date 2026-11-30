import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import { useSession } from 'shared/auth/session/SessionProvider';
import {
    ClassesResponseSchema,
    TeacherRequestResponseSchema,
    TeacherStatusResponseSchema,
} from 'shared/schemas';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';

// Self-host classrooms, still behind the instance's QZ_CLASSES flag.

export type TeacherStatusResponse = z.infer<typeof TeacherStatusResponseSchema>;

export const TEACHER_STATUS_KEY = ['teacher', 'status'];
const CLASSES_KEY = ['classes'];
const SETTLED_STALE_MS = 5 * 60_000;

const isPending = (data: TeacherStatusResponse | undefined) =>
    data?.enabled === true && data.status === 'pending';

export const useTeacherStatus = () => {
    const { isAuthenticated } = useSession();
    return useQuery({
        queryKey: TEACHER_STATUS_KEY,
        queryFn: async () => {
            const body = await fetchJson(`${BASE_API_URL}/teacher/status`, {
                credentials: 'same-origin',
            });
            return validate({
                schema: TeacherStatusResponseSchema,
                data: body,
                type: 'response',
                context: 'TeacherStatus',
                reThrow: true,
            });
        },
        enabled: isAuthenticated,
        retry: false,
        // An admin approves in another browser, so a pending request is
        // refetched on every mount and focus until it settles.
        staleTime: (query) =>
            isPending(query.state.data) ? 0 : SETTLED_STALE_MS,
    });
};

// False while loading or offline, so teacher UI never flashes for others.
export const useIsTeacher = (): boolean => {
    const { data } = useTeacherStatus();
    return data?.enabled === true && data.status === 'approved';
};

export const useRequestTeacher = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => {
            const data = await fetchJson(`${BASE_API_URL}/teacher/request`, {
                ...(await getCommonPostRequestProps()),
                body: '{}',
            });
            return validate({
                schema: TeacherRequestResponseSchema,
                data,
                type: 'response',
                context: 'RequestTeacher',
                reThrow: true,
            });
        },
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: TEACHER_STATUS_KEY }),
    });
};

export const useClasses = (enabled: boolean) =>
    useQuery({
        queryKey: CLASSES_KEY,
        queryFn: async () => {
            const data = await fetchJson(`${BASE_API_URL}/classes`, {
                credentials: 'same-origin',
            });
            return validate({
                schema: ClassesResponseSchema,
                data,
                type: 'response',
                context: 'Classes',
                reThrow: true,
            }).classes;
        },
        enabled,
    });
