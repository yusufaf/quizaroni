import { Alert, AlertTitle, Box, Typography } from '@mui/material/';
import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';
import type { SkippedMedia, SkippedReason } from 'shared/utilities/ankiMedia';

// Caps the list so a deck without its media can't flood the page.
const CARD_LIMIT = 200;

/** Null when the reason is the same for every file, so not worth a mention. */
export const SKIPPED_REASON_KEY: Record<
    SkippedReason,
    ParseKeys<'common'> | null
> = {
    missing: 'create.mediaReasonMissing',
    notInPackage: 'create.mediaReasonNotInPackage',
    unsupported: 'create.mediaReasonUnsupported',
    empty: 'create.mediaReasonEmpty',
    tooLarge: 'create.mediaReasonTooLarge',
    unreadable: 'create.mediaReasonUnreadable',
    notImported: null,
};

export type MediaRow = {
    label: string;
    files: { name: string; reasonKey: ParseKeys<'common'> | null }[];
    leftOut?: boolean;
};

export const skippedRows = (skipped: SkippedMedia[]): MediaRow[] =>
    skipped.map(({ cardUUID, label, files }) => ({
        label,
        files: files.map(({ name, reason }) => ({
            name,
            reasonKey: SKIPPED_REASON_KEY[reason],
        })),
        leftOut: cardUUID === null,
    }));

/** Cards and the files they go without. */
export const MediaRows = ({ rows }: { rows: MediaRow[] }) => {
    const { t } = useTranslation();
    const hidden = rows.length - CARD_LIMIT;

    return (
        <>
            <Box
                component="ul"
                sx={{
                    m: 0,
                    pl: '1.25rem',
                    maxHeight: '8rem',
                    overflowY: 'auto',
                    overflowWrap: 'anywhere',
                }}
            >
                {rows
                    .slice(0, CARD_LIMIT)
                    .map(({ label, files, leftOut }, index) => (
                        <li key={index}>
                            <strong>{label}</strong>{' '}
                            <Typography component="span" variant="caption">
                                {files
                                    .map(({ name, reasonKey }) =>
                                        reasonKey
                                            ? `${name} (${t(reasonKey)})`
                                            : name
                                    )
                                    .join(', ')}
                            </Typography>
                            {leftOut && (
                                <> {t('create.mediaCardLeftOut')}</>
                            )}
                        </li>
                    ))}
            </Box>
            {hidden > 0 && (
                <Typography variant="caption">
                    {t('create.rowErrorsMore', { count: hidden })}
                </Typography>
            )}
        </>
    );
};

const SkippedMediaList = ({ skipped }: { skipped: SkippedMedia[] }) => {
    const { t } = useTranslation();
    return (
        // ImportFlow's status region announces the count.
        <Alert severity="warning" role="none">
            <AlertTitle>
                {t('create.apkgMediaSkipped', { count: skipped.length })}
            </AlertTitle>
            <MediaRows rows={skippedRows(skipped)} />
        </Alert>
    );
};

export default SkippedMediaList;
