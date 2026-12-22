// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
    type AssignmentStudySettings,
    DEFAULT_ASSIGNMENT_SETTINGS,
} from '@quizaroni/shared-types';
import { useAssignmentSettingsCache } from 'state/stores/assignmentSettingsCache';
import {
    type ClassDetail,
    STUDY_ASSIGNMENT_TIMEOUT_MS,
    useAddClassSets,
    useAssignmentDefaults,
    useAssignmentProgress,
    useCreateAssignment,
    useCreateClassInvite,
    useDeleteAssignment,
    useDeleteClass,
    useLeaveClass,
    useRegenerateJoinCode,
    useRemoveClassSet,
    useRenameClass,
    useStudyAssignment,
} from './classesAPI';

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'u1' }, isAuthenticated: true }),
}));

vi.mock('./teacherAPI', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./teacherAPI')>()),
    useClassesEnabled: () => true,
}));

const respond = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const renderWith = <T,>(hook: () => T) => {
    const client = new QueryClient({
        defaultOptions: { mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { client, ...renderHook(hook, { wrapper }) };
};

const renderLeave = () => renderWith(() => useLeaveClass('c1'));

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('useLeaveClass', () => {
    it('posts to the class’s leave route', async () => {
        const fetch = vi.fn().mockResolvedValue(respond(200, { ok: true }));
        vi.stubGlobal('fetch', fetch);
        const { result } = renderLeave();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/leave');
    });

    it('counts a 404 as left: the user is already out of the class', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(respond(404, { message: 'Not found' }))
        );
        const { result } = renderLeave();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });

    it('fails on any other error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(respond(409, { message: 'Owner' }))
        );
        const { result } = renderLeave();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isError).toBe(true));
    });
});

const CLASS: ClassDetail = {
    id: 'c1',
    name: 'Biology',
    role: 'owner',
    memberCount: 2,
    joinCode: 'ABCDEFGH',
    joinCodeEnabled: true,
    joinCodeExpiresAt: null,
};

describe('useRenameClass', () => {
    it('posts the name and updates the cached class', async () => {
        const renamed = { ...CLASS, name: 'Chemistry' };
        const fetch = vi
            .fn()
            .mockResolvedValue(respond(200, { class: renamed }));
        vi.stubGlobal('fetch', fetch);
        const { client, result } = renderWith(() => useRenameClass('c1'));
        client.setQueryData(['classes', 'u1', 'class', 'c1'], CLASS);
        act(() => result.current.mutate('Chemistry'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        const [url, init] = fetch.mock.calls[0]!;
        expect(url).toBe('/api/classes/c1/name');
        expect(JSON.parse(init.body)).toEqual({ name: 'Chemistry' });
        expect(client.getQueryData(['classes', 'u1', 'class', 'c1'])).toEqual(
            renamed
        );
    });
});

describe('useDeleteClass', () => {
    const renderDelete = () => renderWith(() => useDeleteClass('c1'));

    it('sends DELETE to the class', async () => {
        const fetch = vi.fn().mockResolvedValue(respond(200, { ok: true }));
        vi.stubGlobal('fetch', fetch);
        const { result } = renderDelete();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        const [url, init] = fetch.mock.calls[0]!;
        expect(url).toBe('/api/classes/c1');
        expect(init.method).toBe('DELETE');
    });

    it('counts a 404 as deleted: the class is already gone', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(respond(404, { message: 'Not found' }))
        );
        const { result } = renderDelete();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });

    it('fails on any other error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(respond(403, { message: 'Forbidden' }))
        );
        const { result } = renderDelete();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isError).toBe(true));
    });
});

describe('join controls', () => {
    it('regenerating updates the cached class', async () => {
        const fresh = { ...CLASS, joinCode: 'BBBBBBBB' };
        const fetch = vi.fn().mockResolvedValue(respond(200, { class: fresh }));
        vi.stubGlobal('fetch', fetch);
        const { client, result } = renderWith(() =>
            useRegenerateJoinCode('c1')
        );
        client.setQueryData(['classes', 'u1', 'class', 'c1'], CLASS);
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/join-code');
        expect(fetch.mock.calls[0]![1].body).toBe('{}');
        expect(client.getQueryData(['classes', 'u1', 'class', 'c1'])).toEqual(
            fresh
        );
    });

    it('regenerating with revokeStudentInvites sends it and refetches the invite links', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValue(
                respond(200, { class: { ...CLASS, joinCode: 'BBBBBBBB' } })
            );
        vi.stubGlobal('fetch', fetch);
        const { client, result } = renderWith(() =>
            useRegenerateJoinCode('c1')
        );
        client.setQueryData(['classes', 'u1', 'invites', 'c1'], []);
        act(() => result.current.mutate({ revokeStudentInvites: true }));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
            revokeStudentInvites: true,
        });
        expect(
            client.getQueryState(['classes', 'u1', 'invites', 'c1'])
                ?.isInvalidated
        ).toBe(true);
    });

    it('creating an invite returns its token', async () => {
        const invite = {
            id: 'i1',
            role: 'student',
            uses: 0,
            maxUses: null,
            status: 'active',
            createdAt: '2026-12-01T10:00:00.000Z',
            expiresAt: null,
        };
        const fetch = vi
            .fn()
            .mockResolvedValue(respond(201, { invite, token: 'tok' }));
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWith(() => useCreateClassInvite('c1'));
        let token = '';
        await act(async () => {
            ({ token } = await result.current.mutateAsync({
                role: 'student',
                expiresInDays: null,
                maxUses: null,
            }));
        });
        expect(token).toBe('tok');
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/invites');
        expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toEqual({
            role: 'student',
            expiresInDays: null,
            maxUses: null,
        });
    });
});

const ASSIGNMENT = {
    id: 'a1',
    classId: 'c1',
    className: 'Biology',
    studysetUUID: '11111111-1111-4111-8111-111111111111',
    setTitle: 'Cells',
    title: 'Quiz',
    dueAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    createdByViewer: true,
    completedByViewer: false,
    settings: DEFAULT_ASSIGNMENT_SETTINGS,
    attemptsByViewer: 0,
    visibleToStudents: true,
};

// Every assignments query (the class tab and the Due list) shares this prefix.
const ASSIGNMENTS_PREFIX = ['classes', 'u1', 'assignments'];

const invalidated = (client: QueryClient) =>
    vi.spyOn(client, 'invalidateQueries');

describe('assignments', () => {
    it('creating posts the assignment and refreshes assignment lists', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValue(respond(201, { assignment: ASSIGNMENT }));
        vi.stubGlobal('fetch', fetch);
        const { client, result } = renderWith(() => useCreateAssignment('c1'));
        const spy = invalidated(client);
        const input = {
            studysetUUID: ASSIGNMENT.studysetUUID,
            title: 'Quiz',
            dueAt: '2026-12-10T17:00:00.000Z',
        };
        act(() => result.current.mutate(input));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual(ASSIGNMENT);
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/assignments');
        expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual(input);
        expect(spy).toHaveBeenCalledWith({ queryKey: ASSIGNMENTS_PREFIX });
    });

    it('deleting sends DELETE and refreshes assignment lists', async () => {
        const fetch = vi.fn().mockResolvedValue(respond(200, { ok: true }));
        vi.stubGlobal('fetch', fetch);
        const { client, result } = renderWith(() => useDeleteAssignment('c1'));
        const spy = invalidated(client);
        act(() => result.current.mutate('a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/assignments/a1');
        expect(fetch.mock.calls[0]![1].method).toBe('DELETE');
        expect(spy).toHaveBeenCalledWith({ queryKey: ASSIGNMENTS_PREFIX });
    });

    it('sharing or unsharing a set refreshes assignment lists', async () => {
        vi.stubGlobal(
            'fetch',
            // A Response body reads once; each call gets its own.
            vi.fn(async () => respond(200, { sets: [], removed: true }))
        );
        const add = renderWith(() => useAddClassSets('c1'));
        const addSpy = invalidated(add.client);
        act(() => add.result.current.mutate([ASSIGNMENT.studysetUUID]));
        await waitFor(() => expect(add.result.current.isSuccess).toBe(true));
        expect(addSpy).toHaveBeenCalledWith({ queryKey: ASSIGNMENTS_PREFIX });

        const remove = renderWith(() => useRemoveClassSet('c1'));
        const removeSpy = invalidated(remove.client);
        act(() => remove.result.current.mutate(ASSIGNMENT.studysetUUID));
        await waitFor(() => expect(remove.result.current.isSuccess).toBe(true));
        expect(removeSpy).toHaveBeenCalledWith({
            queryKey: ASSIGNMENTS_PREFIX,
        });
    });

    it('reads an assignment without completedByViewer as not completed', async () => {
        const { completedByViewer: _, ...older } = ASSIGNMENT;
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValue(
                    respond(200, { assignment: older, students: [] })
                )
        );
        const { result } = renderWith(() => useAssignmentProgress('c1', 'a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.assignment.completedByViewer).toBe(false);
    });

    it('parses a server from before missed cards and emails', async () => {
        const student = {
            userId: 's1',
            name: 'Ada',
            status: 'completed',
            bestAccuracy: 75,
            timeSpentSeconds: 120,
            late: false,
            completedAt: '2026-12-02T10:00:00.000Z',
            lastActivityAt: '2026-12-02T10:00:00.000Z',
        };
        const fetch = vi
            .fn()
            .mockResolvedValue(
                respond(200, { assignment: ASSIGNMENT, students: [student] })
            );
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWith(() => useAssignmentProgress('c1', 'a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe(
            '/api/classes/c1/assignments/a1/progress'
        );
        expect(result.current.data?.students).toEqual([
            { ...student, email: '' },
        ]);
        expect(result.current.data?.missedCards).toEqual([]);
    });

    it('loads missed cards and student emails', async () => {
        const student = {
            userId: 's1',
            name: 'Ada',
            email: 'ada@example.com',
            status: 'in_progress',
            bestAccuracy: null,
            timeSpentSeconds: 60,
            late: false,
            completedAt: null,
            lastActivityAt: '2026-12-02T10:00:00.000Z',
        };
        const missedCards = [
            {
                cardUUID: 'c1',
                prompt: 'Mitosis',
                deleted: true,
                missedBy: 1,
                misses: 2,
                answers: 3,
            },
        ];
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(
                respond(200, {
                    assignment: ASSIGNMENT,
                    students: [student],
                    missedCards,
                })
            )
        );
        const { result } = renderWith(() => useAssignmentProgress('c1', 'a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.students).toEqual([student]);
        expect(result.current.data?.missedCards).toEqual(missedCards);
    });
});

describe('assignment study settings', () => {
    const SETTINGS: AssignmentStudySettings = {
        ...DEFAULT_ASSIGNMENT_SETTINGS,
        modes: ['matching'],
        maxAttempts: 2,
    };
    const entry = {
        settings: SETTINGS,
        attemptsByViewer: 1,
        attemptSessionIds: ['s1'],
    };
    const studyResponse = () =>
        respond(200, {
            assignment: {
                ...ASSIGNMENT,
                settings: SETTINGS,
                attemptsByViewer: 1,
            },
            attemptSessionIds: ['s1'],
        });
    const cache = () => useAssignmentSettingsCache.getState();

    beforeEach(() => {
        useAssignmentSettingsCache.setState(
            useAssignmentSettingsCache.getInitialState(),
            true
        );
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('useStudyAssignment parses settings, attemptsByViewer and attemptSessionIds', async () => {
        const fetch = vi.fn(async (_url: string) => studyResponse());
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWith(() => useStudyAssignment('a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/assignments/a1');
        expect(result.current.data).toEqual(entry);
        expect(cache().get('u1', 'a1')).toEqual(entry);
    });

    it('a 404 resolves to null and clears the cache', async () => {
        cache().save('u1', 'a1', entry);
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => respond(404, { message: 'Not found' }))
        );
        const { result } = renderWith(() => useStudyAssignment('a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toBeNull();
        expect(cache().get('u1', 'a1')).toBeNull();
    });

    it('an old server response without settings or ids parses with defaults', async () => {
        const {
            settings: _settings,
            attemptsByViewer: _attempts,
            ...older
        } = ASSIGNMENT;
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => respond(200, { assignment: older }))
        );
        const { result } = renderWith(() => useStudyAssignment('a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual({
            settings: DEFAULT_ASSIGNMENT_SETTINGS,
            attemptsByViewer: 0,
            attemptSessionIds: [],
        });
    });

    it('a bad settings field falls back on its own', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                respond(200, {
                    assignment: {
                        ...ASSIGNMENT,
                        settings: { ...SETTINGS, maxAttempts: 0 },
                    },
                    attemptSessionIds: [],
                })
            )
        );
        const { result } = renderWith(() => useStudyAssignment('a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.settings).toEqual({
            ...SETTINGS,
            maxAttempts: null,
        });
    });

    it('remounting refetches even with fresh cached data', async () => {
        const fetch = vi.fn(async () => studyResponse());
        vi.stubGlobal('fetch', fetch);
        const client = new QueryClient({
            defaultOptions: { queries: { staleTime: 5 * 60_000 } },
        });
        const wrapper = ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={client}>
                {children}
            </QueryClientProvider>
        );
        const first = renderHook(() => useStudyAssignment('a1'), { wrapper });
        await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
        first.unmount();
        const second = renderHook(() => useStudyAssignment('a1'), { wrapper });
        expect(second.result.current.isFetchedAfterMount).toBe(false);
        await waitFor(() =>
            expect(second.result.current.isFetchedAfterMount).toBe(true)
        );
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('a failed fetch returns the cached entry', async () => {
        cache().save('u1', 'a1', entry);
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                throw new TypeError('Failed to fetch');
            })
        );
        const { result } = renderWith(() => useStudyAssignment('a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual(entry);
    });

    it('a failed fetch with no cache errors', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => respond(500, { message: 'Down' }))
        );
        const { result } = renderWith(() => useStudyAssignment('a1'));
        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.data).toBeUndefined();
    });

    it('a fetch that never settles times out and returns the cached entry', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        cache().save('u1', 'a1', entry);
        vi.stubGlobal(
            'fetch',
            vi.fn(
                (_url: string, init: RequestInit) =>
                    new Promise((_resolve, reject) => {
                        init.signal?.addEventListener('abort', () =>
                            reject(new DOMException('Aborted', 'AbortError'))
                        );
                    })
            )
        );
        const { result } = renderWith(() => useStudyAssignment('a1'));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(STUDY_ASSIGNMENT_TIMEOUT_MS);
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual(entry);
    });

    it("the cache is per account: another user's entry is not returned", async () => {
        cache().save('u2', 'a1', entry);
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                throw new TypeError('Failed to fetch');
            })
        );
        const { result } = renderWith(() => useStudyAssignment('a1'));
        await waitFor(() => expect(result.current.isError).toBe(true));
    });

    it('useAssignmentDefaults reads the instance defaults', async () => {
        const fetch = vi.fn(async (_url: string) =>
            respond(200, { defaults: { ...SETTINGS } })
        );
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWith(() => useAssignmentDefaults(true));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe(
            '/api/classes/assignments/defaults'
        );
        expect(result.current.data).toEqual(SETTINGS);
    });

    it('useAssignmentDefaults waits until enabled', () => {
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        renderWith(() => useAssignmentDefaults(false));
        expect(fetch).not.toHaveBeenCalled();
    });
});
