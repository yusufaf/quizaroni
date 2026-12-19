export const REPORT_REASONS = [
    'spam',
    'offensive',
    'personal',
    'copyright',
    'other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_DETAILS_MAX_CHARS = 1000;
