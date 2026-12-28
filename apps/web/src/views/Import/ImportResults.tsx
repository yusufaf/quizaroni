import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Link, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import type { ParseKeys } from 'i18next';
import {
    type MediaRow,
    MediaRows,
    skippedRows,
} from 'components/ImportFlow/SkippedMediaList';
import type { MediaFailure } from 'shared/utilities/importSets';
import {
    canRetry,
    canRetryMedia,
    failedMediaCount,
    hasMediaLeft,
    type ImportItem,
} from 'state/stores/importSets';

type Props = {
    items: ImportItem[];
    onRetry: () => void;
    /** Goes back to the page's first step. */
    onMore: () => void;
    moreLabel: string;
};

const FAILURE_TEXT = {
    tooLarge: 'import.failedTooLarge',
    setLimit: 'errors.tooManySets',
    other: 'import.failedOther',
} as const;

// Null where one message stands for all the files.
const MEDIA_FAILURE_KEY: Record<MediaFailure, ParseKeys<'common'> | null> = {
    storageFull: null,
    setFull: 'import.mediaReasonSetFull',
    gone: 'import.mediaReasonGone',
    tooLarge: 'create.mediaReasonTooLarge',
    unsupported: 'create.mediaReasonUnsupported',
    unreadable: 'create.mediaReasonUnreadable',
    other: 'import.mediaReasonOther',
};

const failedRows = ({ media }: ImportItem): MediaRow[] => {
    const rows = new Map<string, MediaRow>();
    media.forEach(({ cardUUID, label, file, failure }) => {
        if (!failure) return;
        const row = rows.get(cardUUID) ?? { label, files: [] };
        row.files.push({
            name: file.name,
            reasonKey: MEDIA_FAILURE_KEY[failure],
        });
        rows.set(cardUUID, row);
    });
    return [...rows.values()];
};

/** The images and audio a created set goes without. */
const MediaLeft = ({ item }: { item: ImportItem }) => {
    const { t } = useTranslation();
    const count = item.skippedMedia.reduce(
        (sum, { files }) => sum + files.length,
        failedMediaCount(item)
    );
    return (
        <>
            {item.media.some(({ failure }) => failure === 'storageFull') && (
                <Typography variant="body2">
                    {t('errors.storageFull')}
                </Typography>
            )}
            <Typography component="details" variant="body2">
                <summary>{t('import.mediaLeft', { count })}</summary>
                <MediaRows
                    rows={[
                        ...failedRows(item),
                        ...skippedRows(item.skippedMedia),
                    ]}
                />
            </Typography>
        </>
    );
};

/** What an import made, and what it couldn't. */
const ImportResults = ({ items, onRetry, onMore, moreLabel }: Props) => {
    const { t } = useTranslation();
    const [isOffline, setIsOffline] = useState(false);
    const headingRef = useRef<HTMLHeadingElement>(null);
    // The button that was pressed is gone, so focus would be lost.
    useEffect(() => headingRef.current?.focus(), []);

    const created = items.filter((item) => item.status === 'created');
    const failed = items.filter((item) => item.status === 'failed');

    const handleRetry = () => {
        setIsOffline(!navigator.onLine);
        if (navigator.onLine) onRetry();
    };

    return (
        <Stack spacing={3}>
            <Typography
                component="h2"
                variant="h6"
                ref={headingRef}
                tabIndex={-1}
                sx={{ '&:focus': { outline: 'none' } }}
            >
                {created.length > 0
                    ? t('import.createdHeading', { count: created.length })
                    : t('import.failedHeading')}
            </Typography>

            {created.length > 0 && (
                <Box component="ul" sx={{ m: 0, pl: 3 }}>
                    {created.map((item) => (
                        <Box
                            component="li"
                            key={item.studysetUUID}
                            sx={{ py: 0.5, overflowWrap: 'anywhere' }}
                        >
                            <Link
                                component={RouterLink}
                                to={`/view/${item.studysetUUID}`}
                            >
                                {item.title}
                            </Link>{' '}
                            <Typography
                                component="span"
                                variant="body2"
                                color="text.secondary"
                            >
                                {t('create.cardCount', {
                                    count: item.cardCount,
                                })}
                            </Typography>
                            {hasMediaLeft(item) && <MediaLeft item={item} />}
                        </Box>
                    ))}
                </Box>
            )}

            {failed.length > 0 && (
                <Alert severity="error">
                    {t('import.failedList', { count: failed.length })}
                    <Box component="ul" sx={{ m: 0, pl: 3 }}>
                        {failed.map((item) => (
                            <Box
                                component="li"
                                key={item.studysetUUID}
                                sx={{ overflowWrap: 'anywhere' }}
                            >
                                <strong>{item.title}</strong>
                                <br />
                                {t(FAILURE_TEXT[item.failure ?? 'other'])}
                            </Box>
                        ))}
                    </Box>
                </Alert>
            )}

            <Box role="status">
                {isOffline && (
                    <Alert severity="error" role="none">
                        {t('import.offline')}
                    </Alert>
                )}
            </Box>

            <Stack direction="row" gap={1} flexWrap="wrap">
                {(failed.some(canRetry) || created.some(canRetryMedia)) && (
                    <Button variant="contained" onClick={handleRetry}>
                        {t('import.retry')}
                    </Button>
                )}
                <Button component={RouterLink} to="/" variant="outlined">
                    {t('import.goToSets')}
                </Button>
                <Button onClick={onMore}>{moreLabel}</Button>
            </Stack>
        </Stack>
    );
};

export default ImportResults;
