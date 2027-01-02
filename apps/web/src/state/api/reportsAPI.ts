import { useMutation } from '@tanstack/react-query';
import type {
    ProfileReportReason,
    ReportReason,
} from '@quizaroni/shared-types';
import { ReportSetResponseSchema } from 'shared/schemas';
import { validate } from 'shared/validation';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
} from './apiClient';

export type ReportSetInput = {
    studysetUUID: string;
    reason: ReportReason;
    details?: string;
};

export type ReportProfileInput = {
    username: string;
    reason: ProfileReportReason;
    details?: string;
};

const useReport = <T>(url: string, context: string) =>
    useMutation({
        mutationFn: async (input: T) =>
            validate({
                schema: ReportSetResponseSchema,
                data: await fetchJson(url, {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify(input),
                }),
                type: 'response',
                context,
                reThrow: true,
            }),
    });

export const useReportSet = () =>
    useReport<ReportSetInput>(`${BASE_API_URL}/reports`, 'ReportSet');

export const useReportProfile = () =>
    useReport<ReportProfileInput>(
        `${BASE_API_URL}/reports/profile`,
        'ReportProfile'
    );
