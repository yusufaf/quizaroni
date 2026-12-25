import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import {
    DriveBackupStatusSchema,
    DriveConnectResponseSchema,
} from 'shared/schemas';
import { useSession } from 'shared/auth/session/SessionProvider';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';

export type DriveBackupStatus = z.infer<typeof DriveBackupStatusSchema>;

// Per user: the cache outlives a sign-out, and this holds a Google address.
const useStatusKey = () => ['drive-backup', useSession().user?.id ?? null];
const POLL_MS = 2000;

const readStatus = (data: unknown): DriveBackupStatus =>
    validate({
        schema: DriveBackupStatusSchema,
        data,
        type: 'response',
        context: 'DriveBackupStatus',
        reThrow: true,
    });

/** The user's Google Drive backup; asks again while one is running. */
export const useDriveBackup = () =>
    useQuery({
        queryKey: useStatusKey(),
        queryFn: async () =>
            readStatus(
                await fetchJson(`${BASE_API_URL}/drive-backup/status`, {
                    credentials: 'same-origin',
                })
            ),
        retry: false,
        staleTime: 60_000,
        refetchInterval: ({ state: { data } }) =>
            data?.enabled && data.running ? POLL_MS : false,
    });

/** Resolves to the Google page where the user gives access. */
export const useConnectDrive = () =>
    useMutation({
        mutationFn: async () =>
            validate({
                schema: DriveConnectResponseSchema,
                data: await fetchJson(`${BASE_API_URL}/drive-backup/connect`, {
                    ...(await getCommonPostRequestProps()),
                    body: '{}',
                }),
                type: 'response',
                context: 'DriveConnect',
                reThrow: true,
            }).url,
    });

const useStatusMutation = (send: () => Promise<unknown>) => {
    const queryClient = useQueryClient();
    const queryKey = useStatusKey();
    return useMutation({
        mutationFn: async () => readStatus(await send()),
        onSuccess: async (status) => {
            // An answer already on its way would show the state from before.
            await queryClient.cancelQueries({ queryKey });
            queryClient.setQueryData(queryKey, status);
        },
        // Refused may mean the connection has ended, such as after a password
        // change on another device.
        onError: () => queryClient.invalidateQueries({ queryKey }),
    });
};

export const useRunDriveBackup = () =>
    useStatusMutation(async () =>
        fetchJson(`${BASE_API_URL}/drive-backup/run`, {
            ...(await getCommonPostRequestProps()),
            body: '{}',
        })
    );

export const useDisconnectDrive = () =>
    useStatusMutation(async () =>
        fetchJson(`${BASE_API_URL}/drive-backup/disconnect`, {
            ...(await getCommonPostRequestProps()),
            body: '{}',
        })
    );
