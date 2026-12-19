import { useMutation } from '@tanstack/react-query';
import type { ReportReason } from '@quizaroni/shared-types';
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

export const useReportSet = () =>
    useMutation({
        mutationFn: async (input: ReportSetInput) => {
            const data = await fetchJson(`${BASE_API_URL}/reports`, {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify(input),
            });
            return validate({
                schema: ReportSetResponseSchema,
                data,
                type: 'response',
                context: 'ReportSet',
                reThrow: true,
            });
        },
    });
