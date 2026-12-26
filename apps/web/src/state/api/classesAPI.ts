import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type {
    AssignmentStudySettings,
    BulkStudentInput,
    BulkStudentRowError,
    CreatedStudent,
} from '@quizaroni/shared-types';
import { useSession } from 'shared/auth/session/SessionProvider';
import {
    AssignmentDefaultsResponseSchema,
    BulkStudentErrorsSchema,
    AssignmentProgressResponseSchema,
    ClassAssignmentResponseSchema,
    ClassAssignmentsResponseSchema,
    ClassesResponseSchema,
    ClassInvitesResponseSchema,
    ClassMembersResponseSchema,
    ClassResponseSchema,
    ClassSetsResponseSchema,
    ClassStudysetResponseSchema,
    CreateClassInviteResponseSchema,
    CreatedStudentsResponseSchema,
    InvitePreviewResponseSchema,
    JoinClassResponseSchema,
    JoinPreviewResponseSchema,
    StudyAssignmentResponseSchema,
} from 'shared/schemas';
import type { Studyset } from 'shared/types';
import { validate } from 'shared/validation';
import {
    type StudyAssignmentEntry,
    useAssignmentSettingsCache,
} from 'state/stores/assignmentSettingsCache';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
    HttpError,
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
// An invite preview also says which role the invite gives.
export type JoinPreview = z.infer<typeof JoinPreviewResponseSchema> & {
    role?: z.infer<typeof InvitePreviewResponseSchema>['role'];
};
export type JoinSource =
    | { kind: 'code'; code: string }
    | { kind: 'invite'; token: string };
export type ClassInvite = z.infer<
    typeof ClassInvitesResponseSchema
>['invites'][number];
export type ClassInviteRole = ClassInvite['role'];
export type CreateClassInviteInput = {
    role: ClassInviteRole;
    expiresInDays: number | null;
    maxUses: number | null;
};
export type RegenerateJoinCodeInput = { revokeStudentInvites?: boolean };

export type JoinSettingsInput = {
    enabled?: boolean;
    expiresInDays?: number | null;
};
export type ClassSetSummary = z.infer<
    typeof ClassSetsResponseSchema
>['sets'][number];
export type ClassAssignment = z.infer<
    typeof ClassAssignmentsResponseSchema
>['assignments'][number];
export type StudentProgress = z.infer<
    typeof AssignmentProgressResponseSchema
>['students'][number];
export type MissedCard = z.infer<
    typeof AssignmentProgressResponseSchema
>['missedCards'][number];
export type CreateAssignmentInput = {
    studysetUUID: string;
    title: string;
    dueAt: string | null;
    // Only what the teacher changed: the server fills the rest from the
    // instance defaults.
    settings?: Partial<AssignmentStudySettings>;
};

// A prefix: every class query is cached per account.
const CLASSES_KEY = ['classes'];

export const classKey = (userId: string | null, classId: string) => [
    ...CLASSES_KEY,
    userId,
    'class',
    classId,
];

// A prefix for the class tab and the Due list, refreshed together.
const assignmentsKey = (userId: string | null) => [
    ...CLASSES_KEY,
    userId,
    'assignments',
];

const invitesKey = (userId: string | null, classId: string) => [
    ...CLASSES_KEY,
    userId,
    'invites',
    classId,
];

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
        queryKey: classKey(userId, classId),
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

// Every code miss counts against the join limits, so never refetch on its
// own. Invite links don't count, but a used-up one stays used up.
export const useJoinPreview = (source: JoinSource | null) => {
    const userId = useUserId();
    return useQuery({
        queryKey: [
            ...CLASSES_KEY,
            userId,
            'join',
            source?.kind ?? null,
            source === null
                ? null
                : source.kind === 'code'
                  ? source.code
                  : source.token,
        ],
        queryFn: (): Promise<JoinPreview> =>
            source?.kind === 'invite'
                ? get(
                      `${BASE_API_URL}/classes/join/invite/${encodeURIComponent(source.token)}`,
                      InvitePreviewResponseSchema,
                      'InvitePreview'
                  )
                : get(
                      `${BASE_API_URL}/classes/join/${encodeURIComponent(source?.code ?? '')}`,
                      JoinPreviewResponseSchema,
                      'JoinPreview'
                  ),
        enabled: source !== null,
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: Infinity,
    });
};

export const useJoinClass = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (source: JoinSource) => {
            const data = await fetchJson(
                source.kind === 'code'
                    ? `${BASE_API_URL}/classes/join/${encodeURIComponent(source.code)}`
                    : `${BASE_API_URL}/classes/join/invite/${encodeURIComponent(source.token)}`,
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
        onSuccess: (sets) => {
            queryClient.setQueryData(classSetsKey(userId, classId), sets);
            // Re-sharing a set brings back its assignments.
            void queryClient.invalidateQueries({
                queryKey: assignmentsKey(userId),
            });
        },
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
        onSuccess: () => {
            void queryClient.invalidateQueries({
                queryKey: classSetsKey(userId, classId),
            });
            // Unsharing a set hides its assignments.
            void queryClient.invalidateQueries({
                queryKey: assignmentsKey(userId),
            });
        },
    });
};

// Assignments in every class where the user is a student. Due dates move
// past while the page is open, so it refetches whenever it mounts.
export const useDueAssignments = () => {
    const { isAuthenticated, user } = useSession();
    const enabled = useClassesEnabled();
    return useQuery({
        queryKey: [...assignmentsKey(user?.id ?? null), 'due'],
        queryFn: async () =>
            (
                await get(
                    `${BASE_API_URL}/classes/assignments/due`,
                    ClassAssignmentsResponseSchema,
                    'DueAssignments'
                )
            ).assignments,
        enabled: isAuthenticated && enabled,
        staleTime: 0,
    });
};

// Like useClassSets, mounted only under a loaded class.
export const useClassAssignments = (classId: string) => {
    const userId = useUserId();
    return useQuery({
        queryKey: [...assignmentsKey(userId), 'class', classId],
        queryFn: async () =>
            (
                await get(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/assignments`,
                    ClassAssignmentsResponseSchema,
                    'ClassAssignments'
                )
            ).assignments,
    });
};

// A class manager's per-student results. 403/404 aren't retried, so the page
// shows NotFound at once.
export const useAssignmentProgress = (
    classId: string,
    assignmentId: string
) => {
    const userId = useUserId();
    const enabled = useClassesEnabled();
    return useQuery({
        queryKey: [
            ...assignmentsKey(userId),
            'progress',
            classId,
            assignmentId,
        ],
        queryFn: () =>
            get(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/assignments/${encodeURIComponent(assignmentId)}/progress`,
                AssignmentProgressResponseSchema,
                'AssignmentProgress'
            ),
        enabled,
        staleTime: 0,
        retry: false,
    });
};

// What a new assignment's settings start from, for the create dialog.
export const useAssignmentDefaults = (enabled: boolean) => {
    const userId = useUserId();
    return useQuery({
        queryKey: [...CLASSES_KEY, userId, 'assignment-defaults'],
        queryFn: async () =>
            (
                await get(
                    `${BASE_API_URL}/classes/assignments/defaults`,
                    AssignmentDefaultsResponseSchema,
                    'AssignmentDefaults'
                )
            ).defaults,
        enabled,
    });
};

// A hung request would hold study on its loading screen; past this the
// cached settings (or none) apply.
export const STUDY_ASSIGNMENT_TIMEOUT_MS = 5_000;

async function fetchStudyAssignment(
    assignmentId: string,
    signal: AbortSignal
): Promise<StudyAssignmentEntry> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, STUDY_ASSIGNMENT_TIMEOUT_MS);
    try {
        const { assignment, attemptSessionIds } = validate({
            schema: StudyAssignmentResponseSchema,
            data: await fetchJson(
                `${BASE_API_URL}/classes/assignments/${encodeURIComponent(assignmentId)}`,
                { credentials: 'same-origin', signal: controller.signal }
            ),
            type: 'response',
            context: 'StudyAssignment',
            reThrow: true,
        });
        return {
            settings: assignment.settings,
            attemptsByViewer: assignment.attemptsByViewer,
            attemptSessionIds,
        };
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
    }
}

// The settings and the viewer's attempts for an assignment session. Always
// refetched on mount, so the study gate never decides on an older visit's
// data. Falls back to the last copy saved on this device, like
// useClassStudyset; null when the server says the assignment is gone.
export const useStudyAssignment = (assignmentId: string | undefined) => {
    const { isAuthenticated, user } = useSession();
    const userId = user?.id ?? null;
    return useQuery({
        queryKey: [...assignmentsKey(userId), 'study', assignmentId],
        queryFn: async ({ signal }): Promise<StudyAssignmentEntry | null> => {
            const cache = useAssignmentSettingsCache.getState();
            if (!userId || !assignmentId) return null;
            try {
                const entry = await fetchStudyAssignment(assignmentId, signal);
                cache.save(userId, assignmentId, entry);
                return entry;
            } catch (error) {
                if (isHttpStatus(error, 404)) {
                    cache.remove(userId, assignmentId);
                    return null;
                }
                const cached = cache.get(userId, assignmentId);
                if (cached) return cached;
                throw error;
            }
        },
        enabled: isAuthenticated && !!assignmentId && !!userId,
        networkMode: 'always',
        retry: false,
        staleTime: 0,
        refetchOnMount: 'always',
    });
};

export const useCreateAssignment = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (input: CreateAssignmentInput) => {
            const data = await fetchJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/assignments`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify(input),
                }
            );
            return validate({
                schema: ClassAssignmentResponseSchema,
                data,
                type: 'response',
                context: 'CreateAssignment',
                reThrow: true,
            }).assignment;
        },
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: assignmentsKey(userId) }),
    });
};

export const useDeleteAssignment = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (assignmentId: string) =>
            fetchJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/assignments/${encodeURIComponent(assignmentId)}`,
                { ...(await getCommonPostRequestProps()), method: 'DELETE' }
            ),
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: assignmentsKey(userId) }),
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

// Like leaving: the deleted class 404s, so its queries go stale without
// refetching while the owner navigates back to the list.
export const useDeleteClass = (classId: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => {
            try {
                await fetchJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}`,
                    {
                        ...(await getCommonPostRequestProps()),
                        method: 'DELETE',
                    }
                );
            } catch (error) {
                // Deleted already, in another tab say.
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

const readClass = (data: unknown, context: string) =>
    validate({
        schema: ClassResponseSchema,
        data,
        type: 'response',
        context,
        reThrow: true,
    }).class;

// These answer with the class, so the page shows the new code, settings or
// name at once; the list refetches for anything else that changed.
export const useRegenerateJoinCode = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (input: RegenerateJoinCodeInput | void) =>
            readClass(
                await fetchJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/join-code`,
                    {
                        ...(await getCommonPostRequestProps()),
                        body: JSON.stringify(input ?? {}),
                    }
                ),
                'RegenerateJoinCode'
            ),
        onSuccess: (cls) => {
            queryClient.setQueryData(classKey(userId, classId), cls);
            void queryClient.invalidateQueries({ queryKey: CLASSES_KEY });
        },
    });
};

export const useJoinSettings = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (settings: JoinSettingsInput) =>
            readClass(
                await fetchJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/join-settings`,
                    {
                        ...(await getCommonPostRequestProps()),
                        body: JSON.stringify(settings),
                    }
                ),
                'JoinSettings'
            ),
        onSuccess: (cls) => {
            queryClient.setQueryData(classKey(userId, classId), cls);
            void queryClient.invalidateQueries({ queryKey: CLASSES_KEY });
        },
    });
};

export const useRenameClass = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (name: string) =>
            readClass(
                await fetchJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/name`,
                    {
                        ...(await getCommonPostRequestProps()),
                        body: JSON.stringify({ name }),
                    }
                ),
                'RenameClass'
            ),
        onSuccess: (cls) => {
            queryClient.setQueryData(classKey(userId, classId), cls);
            void queryClient.invalidateQueries({ queryKey: CLASSES_KEY });
        },
    });
};

export const useClassInvites = (classId: string, enabled: boolean) => {
    const userId = useUserId();
    return useQuery({
        queryKey: invitesKey(userId, classId),
        queryFn: async () =>
            (
                await get(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/invites`,
                    ClassInvitesResponseSchema,
                    'ClassInvites'
                )
            ).invites,
        enabled,
    });
};

export type CreateStudentsResult =
    | { kind: 'created'; students: CreatedStudent[] }
    | { kind: 'invalid'; errors: BulkStudentRowError[] };

// A 409 with row errors is a result the dialog shows, not a failure.
export const useCreateStudents = (classId: string) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (
            students: BulkStudentInput[]
        ): Promise<CreateStudentsResult> => {
            const url = `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/students`;
            const res = await fetch(url, {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify({ students }),
            });
            const body: unknown = await res.json().catch(() => null);
            if (res.status === 201) {
                const data = validate({
                    schema: CreatedStudentsResponseSchema,
                    data: body,
                    type: 'response',
                    context: 'CreateStudents',
                    reThrow: true,
                });
                return { kind: 'created', students: data.students };
            }
            if (res.status === 409) {
                const parsed = BulkStudentErrorsSchema.safeParse(body);
                if (parsed.success) {
                    return { kind: 'invalid', errors: parsed.data.errors };
                }
            }
            throw new HttpError(
                res.status,
                `Request to ${url} failed with status ${res.status}`
            );
        },
        onSuccess: (result) => {
            if (result.kind === 'created') {
                void queryClient.invalidateQueries({ queryKey: CLASSES_KEY });
            }
        },
    });
};

export const useCreateClassInvite = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (input: CreateClassInviteInput) =>
            validate({
                schema: CreateClassInviteResponseSchema,
                data: await fetchJson(
                    `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/invites`,
                    {
                        ...(await getCommonPostRequestProps()),
                        body: JSON.stringify(input),
                    }
                ),
                type: 'response',
                context: 'CreateClassInvite',
                reThrow: true,
            }),
        onSuccess: () =>
            queryClient.invalidateQueries({
                queryKey: invitesKey(userId, classId),
            }),
    });
};

export const useRevokeClassInvite = (classId: string) => {
    const queryClient = useQueryClient();
    const userId = useUserId();
    return useMutation({
        mutationFn: async (inviteId: string) =>
            fetchJson(
                `${BASE_API_URL}/classes/${encodeURIComponent(classId)}/invites/${encodeURIComponent(inviteId)}`,
                { ...(await getCommonPostRequestProps()), method: 'DELETE' }
            ),
        onSuccess: () =>
            queryClient.invalidateQueries({
                queryKey: invitesKey(userId, classId),
            }),
    });
};
