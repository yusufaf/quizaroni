import {
    keepPreviousData,
    useInfiniteQuery,
    useMutation,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import type { z } from 'zod';
import {
    BASE_API_URL,
    fetchJson,
    HttpError,
    getCommonPostRequestProps,
} from './apiClient';
import { validate } from 'shared/validation';
import {
    AdminUsersResponseSchema,
    AllowProfileResponseSchema,
    BanUserResponseSchema,
    CreateInviteResponseSchema,
    DeleteUserResponseSchema,
    HideOwnerSetsResponseSchema,
    ListInvitesResponseSchema,
    OutboxResponseSchema,
    ImageDecisionResponseSchema,
    ProfileDecisionResponseSchema,
    ReportDecisionResponseSchema,
    ReportedImagesResponseSchema,
    ReportedProfilesResponseSchema,
    ReportedSetsResponseSchema,
    RevokeInviteResponseSchema,
    TeacherDecisionResponseSchema,
    TeacherRequestsResponseSchema,
    UnbanUserResponseSchema,
    UserDeletionInfoSchema,
} from 'shared/schemas';
import { TEACHER_STATUS_KEY } from './teacherAPI';

// Self-host only: the instance admin's invites and mail outbox.

export type Invite = z.infer<
    typeof ListInvitesResponseSchema
>['invites'][number];
export type OutboxMessage = z.infer<
    typeof OutboxResponseSchema
>['messages'][number];
export type CreateInviteResponse = z.infer<typeof CreateInviteResponseSchema>;
export type TeacherRequest = z.infer<
    typeof TeacherRequestsResponseSchema
>['requests'][number];

export type ReportedImage = z.infer<
    typeof ReportedImagesResponseSchema
>['images'][number];

export type ReportedSet = z.infer<
    typeof ReportedSetsResponseSchema
>['reports'][number];

export type ReportedProfile = z.infer<
    typeof ReportedProfilesResponseSchema
>['reports'][number];

export type AdminUser = z.infer<
    typeof AdminUsersResponseSchema
>['users'][number];

export type CreateInviteInput = {
    email: string;
    days: number;
    maxUses: number;
};

const INVITES_KEY = ['admin', 'invites'];
const OUTBOX_KEY = ['admin', 'outbox'];
const TEACHER_REQUESTS_KEY = ['admin', 'teacherRequests'];
const REPORTS_KEY = ['admin', 'reports'];
const PROFILE_REPORTS_KEY = ['admin', 'profile-reports'];
const IMAGE_REPORTS_KEY = ['admin', 'image-reports'];
const USERS_KEY = ['admin', 'users'];
const USER_DELETION_KEY = ['admin', 'userDeletion'];
// Everything that shows public sets.
const PUBLIC_SET_KEYS = [
    ['explore-feed'],
    ['explore-featured'],
    ['public-studyset'],
    ['public-profile'],
];

export const useInvites = () =>
    useQuery({
        queryKey: INVITES_KEY,
        queryFn: async () => {
            const data = await fetchJson(`${BASE_API_URL}/admin/invites`, {
                credentials: 'same-origin',
            });
            return validate({
                schema: ListInvitesResponseSchema,
                data,
                type: 'response',
                context: 'ListInvites',
                reThrow: true,
            }).invites;
        },
    });

export const useOutbox = () =>
    useQuery({
        queryKey: OUTBOX_KEY,
        queryFn: async () => {
            const data = await fetchJson(`${BASE_API_URL}/admin/outbox`, {
                credentials: 'same-origin',
            });
            return validate({
                schema: OutboxResponseSchema,
                data,
                type: 'response',
                context: 'Outbox',
                reThrow: true,
            });
        },
    });

const useInvalidateAdmin = () => {
    const queryClient = useQueryClient();
    return () => {
        queryClient.invalidateQueries({ queryKey: INVITES_KEY });
        queryClient.invalidateQueries({ queryKey: OUTBOX_KEY });
    };
};

export const useCreateInvite = () => {
    const invalidate = useInvalidateAdmin();
    return useMutation({
        mutationFn: async ({ email, days, maxUses }: CreateInviteInput) => {
            const trimmed = email.trim();
            // A blank email means anyone; an emailed invite is single-use.
            const body = trimmed ? { email: trimmed, days } : { days, maxUses };
            const data = await fetchJson(`${BASE_API_URL}/admin/invites`, {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify(body),
            });
            return validate({
                schema: CreateInviteResponseSchema,
                data,
                type: 'response',
                context: 'CreateInvite',
                reThrow: true,
            });
        },
        onSuccess: invalidate,
    });
};

export const useRevokeInvite = () => {
    const invalidate = useInvalidateAdmin();
    return useMutation({
        mutationFn: async (id: string) => {
            const data = await fetchJson(
                `${BASE_API_URL}/admin/invites/${encodeURIComponent(id)}/revoke`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: '{}',
                }
            );
            return validate({
                schema: RevokeInviteResponseSchema,
                data,
                type: 'response',
                context: 'RevokeInvite',
                reThrow: true,
            });
        },
        onSuccess: invalidate,
    });
};

// Mounted only while the classrooms flag is on.
export const useTeacherRequests = () =>
    useQuery({
        queryKey: TEACHER_REQUESTS_KEY,
        queryFn: async () => {
            const data = await fetchJson(
                `${BASE_API_URL}/admin/teacher-requests`,
                { credentials: 'same-origin' }
            );
            return validate({
                schema: TeacherRequestsResponseSchema,
                data,
                type: 'response',
                context: 'TeacherRequests',
                reThrow: true,
            }).requests;
        },
    });

// The teacher status key too: an admin may be deciding their own request.
const useInvalidateTeacherRequests = () => {
    const queryClient = useQueryClient();
    return () => {
        queryClient.invalidateQueries({ queryKey: TEACHER_REQUESTS_KEY });
        queryClient.invalidateQueries({ queryKey: TEACHER_STATUS_KEY });
    };
};

const parseDecision = (data: unknown, context: string) =>
    validate({
        schema: TeacherDecisionResponseSchema,
        data,
        type: 'response',
        context,
        reThrow: true,
    });

export const useApproveTeacher = () => {
    const invalidate = useInvalidateTeacherRequests();
    return useMutation({
        mutationFn: async (userId: string) =>
            parseDecision(
                await fetchJson(
                    `${BASE_API_URL}/admin/teacher-requests/${encodeURIComponent(userId)}/approve`,
                    { ...(await getCommonPostRequestProps()), body: '{}' }
                ),
                'ApproveTeacher'
            ),
        onSettled: invalidate,
    });
};

export const useDeclineTeacher = () => {
    const invalidate = useInvalidateTeacherRequests();
    return useMutation({
        mutationFn: async (userId: string) =>
            parseDecision(
                await fetchJson(
                    `${BASE_API_URL}/admin/teacher-requests/${encodeURIComponent(userId)}/decline`,
                    { ...(await getCommonPostRequestProps()), body: '{}' }
                ),
                'DeclineTeacher'
            ),
        onSettled: invalidate,
    });
};

export const useReportedSets = () =>
    useQuery({
        queryKey: REPORTS_KEY,
        queryFn: async () => {
            const data = await fetchJson(`${BASE_API_URL}/admin/reports`, {
                credentials: 'same-origin',
            });
            return validate({
                schema: ReportedSetsResponseSchema,
                data,
                type: 'response',
                context: 'ReportedSets',
                reThrow: true,
            }).reports;
        },
    });

const useReportDecision = (
    url: (studysetUUID: string) => string,
    { takesDown }: { takesDown: boolean }
) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (studysetUUID: string) =>
            validate({
                schema: ReportDecisionResponseSchema,
                data: await fetchJson(url(encodeURIComponent(studysetUUID)), {
                    ...(await getCommonPostRequestProps()),
                    body: '{}',
                }),
                type: 'response',
                context: 'ReportDecision',
                reThrow: true,
            }),
        onSettled: () => {
            const keys = [REPORTS_KEY, ...(takesDown ? PUBLIC_SET_KEYS : [])];
            for (const queryKey of keys) {
                queryClient.invalidateQueries({ queryKey });
            }
        },
    });
};

export const useHideReportedSet = () =>
    useReportDecision((id) => `${BASE_API_URL}/admin/reports/${id}/hide`, {
        takesDown: true,
    });

export const useHideOwnerSets = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (userId: string) =>
            validate({
                schema: HideOwnerSetsResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/admin/users/${encodeURIComponent(userId)}/hide-sets`,
                    { ...(await getCommonPostRequestProps()), body: '{}' }
                ),
                type: 'response',
                context: 'HideOwnerSets',
                reThrow: true,
            }),
        onSettled: () => {
            for (const queryKey of [REPORTS_KEY, ...PUBLIC_SET_KEYS]) {
                queryClient.invalidateQueries({ queryKey });
            }
        },
    });
};

export const useUnpublishReportedSet = () =>
    useReportDecision((id) => `${BASE_API_URL}/admin/reports/${id}/unpublish`, {
        takesDown: true,
    });

export const useDismissReports = () =>
    useReportDecision((id) => `${BASE_API_URL}/admin/reports/${id}/dismiss`, {
        takesDown: false,
    });

export const useReportedProfiles = () =>
    useQuery({
        queryKey: PROFILE_REPORTS_KEY,
        queryFn: async () =>
            validate({
                schema: ReportedProfilesResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/admin/profile-reports`,
                    { credentials: 'same-origin' }
                ),
                type: 'response',
                context: 'ReportedProfiles',
                reThrow: true,
            }).reports,
    });

/** The username the admin is looking at: the server refuses if it changed. */
type ProfileTarget = { userId: string; username: string | null };

const useProfileDecision = (url: (userId: string) => string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ userId, username }: ProfileTarget) =>
            validate({
                schema: ProfileDecisionResponseSchema,
                data: await fetchJson(url(encodeURIComponent(userId)), {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ username }),
                }),
                type: 'response',
                context: 'ProfileDecision',
                reThrow: true,
            }),
        onSettled: () => {
            // Public sets show whether their author has a profile.
            for (const queryKey of [
                PROFILE_REPORTS_KEY,
                USERS_KEY,
                ...PUBLIC_SET_KEYS,
            ]) {
                void queryClient.invalidateQueries({ queryKey });
            }
        },
    });
};

export const useTakeDownProfile = () =>
    useProfileDecision(
        (id) => `${BASE_API_URL}/admin/profile-reports/${id}/take-down`
    );

export const useRemoveUsername = () =>
    useProfileDecision(
        (id) => `${BASE_API_URL}/admin/profile-reports/${id}/remove-username`
    );

export const useDismissProfileReports = () =>
    useProfileDecision(
        (id) => `${BASE_API_URL}/admin/profile-reports/${id}/dismiss`
    );

export const useReportedImages = () =>
    useQuery({
        queryKey: IMAGE_REPORTS_KEY,
        queryFn: async () =>
            validate({
                schema: ReportedImagesResponseSchema,
                data: await fetchJson(`${BASE_API_URL}/admin/image-reports`, {
                    credentials: 'same-origin',
                }),
                type: 'response',
                context: 'ReportedImages',
                reThrow: true,
            }).images,
    });

export const useDecideReportedImage = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (o: { pageId: number; action: 'hide' | 'show' }) =>
            validate({
                schema: ImageDecisionResponseSchema,
                data: await fetchJson(
                    o.action === 'hide'
                        ? `${BASE_API_URL}/admin/image-reports/${o.pageId}/hide`
                        : `${BASE_API_URL}/admin/image-reports/${o.pageId}/show`,
                    { ...(await getCommonPostRequestProps()), body: '{}' }
                ),
                type: 'response',
                context: 'ImageDecision',
                reThrow: true,
            }),
        // This browser's own searches would keep showing the old answer.
        onSettled: () => {
            queryClient.removeQueries({ queryKey: ['images', 'search'] });
            return queryClient.invalidateQueries({
                queryKey: IMAGE_REPORTS_KEY,
            });
        },
    });
};

/** The `code` the server put in an error answer, if any. */
export const errorCodeOf = (err: unknown): string | undefined => {
    if (!(err instanceof HttpError)) return undefined;
    try {
        const { code } = JSON.parse(err.body) as { code?: unknown };
        return typeof code === 'string' ? code : undefined;
    } catch {
        return undefined;
    }
};

export const useAdminUsers = (query: string) =>
    useInfiniteQuery({
        queryKey: [...USERS_KEY, query],
        initialPageParam: '',
        queryFn: async ({ pageParam, signal }) => {
            const params = new URLSearchParams();
            if (query) params.set('q', query);
            if (pageParam) params.set('cursor', pageParam);
            return validate({
                schema: AdminUsersResponseSchema,
                data: await fetchJson(`${BASE_API_URL}/admin/users?${params}`, {
                    credentials: 'same-origin',
                    signal,
                }),
                type: 'response',
                context: 'AdminUsers',
                reThrow: true,
            });
        },
        getNextPageParam: (last) => last.nextCursor,
        placeholderData: keepPreviousData,
    });

// Never cached: the time left on a recent sign-in goes stale.
export const useUserDeletionInfo = (userId: string, enabled: boolean) =>
    useQuery({
        queryKey: [...USER_DELETION_KEY, userId],
        queryFn: async () =>
            validate({
                schema: UserDeletionInfoSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/admin/users/${encodeURIComponent(userId)}/deletion`,
                    { credentials: 'same-origin' }
                ),
                type: 'response',
                context: 'UserDeletionInfo',
                reThrow: true,
            }),
        enabled,
        retry: false,
        staleTime: 0,
        gcTime: 0,
        refetchOnWindowFocus: false,
    });

export const useDeleteUser = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
            userId,
            password,
        }: {
            userId: string;
            password?: string;
        }) =>
            validate({
                schema: DeleteUserResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/admin/users/${encodeURIComponent(userId)}/delete`,
                    {
                        ...(await getCommonPostRequestProps()),
                        body: JSON.stringify({ password }),
                    }
                ),
                type: 'response',
                context: 'DeleteUser',
                reThrow: true,
            }),
        onSuccess: () => {
            for (const queryKey of [
                USERS_KEY,
                REPORTS_KEY,
                PROFILE_REPORTS_KEY,
                TEACHER_REQUESTS_KEY,
                OUTBOX_KEY,
                ...PUBLIC_SET_KEYS,
            ]) {
                void queryClient.invalidateQueries({ queryKey });
            }
        },
        // Someone else deleted them or made them an admin.
        onError: (err) => {
            if (
                (err instanceof HttpError && err.status === 404) ||
                errorCodeOf(err) === 'ADMIN_ACCOUNT'
            ) {
                void queryClient.invalidateQueries({ queryKey: USERS_KEY });
            }
        },
    });
};

export const useBanUser = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
            userId,
            hideSets,
        }: {
            userId: string;
            hideSets: boolean;
        }) =>
            validate({
                schema: BanUserResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/admin/users/${encodeURIComponent(userId)}/ban`,
                    {
                        ...(await getCommonPostRequestProps()),
                        body: JSON.stringify({ hideSets }),
                    }
                ),
                type: 'response',
                context: 'BanUser',
                reThrow: true,
            }),
        onSuccess: ({ hidden }) => {
            if (hidden === 0) return;
            for (const queryKey of [REPORTS_KEY, ...PUBLIC_SET_KEYS]) {
                void queryClient.invalidateQueries({ queryKey });
            }
        },
        // After a failure too: the row may be out of date.
        onSettled: () => queryClient.invalidateQueries({ queryKey: USERS_KEY }),
    });
};

export const useUnbanUser = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (userId: string) =>
            validate({
                schema: UnbanUserResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/admin/users/${encodeURIComponent(userId)}/unban`,
                    { ...(await getCommonPostRequestProps()), body: '{}' }
                ),
                type: 'response',
                context: 'UnbanUser',
                reThrow: true,
            }),
        onSettled: () => queryClient.invalidateQueries({ queryKey: USERS_KEY }),
    });
};

export const useAllowProfile = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (userId: string) =>
            validate({
                schema: AllowProfileResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/admin/users/${encodeURIComponent(userId)}/allow-profile`,
                    { ...(await getCommonPostRequestProps()), body: '{}' }
                ),
                type: 'response',
                context: 'AllowProfile',
                reThrow: true,
            }),
        onSettled: () => {
            for (const queryKey of [USERS_KEY, ...PUBLIC_SET_KEYS]) {
                void queryClient.invalidateQueries({ queryKey });
            }
        },
    });
};
