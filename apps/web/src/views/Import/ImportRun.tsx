import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Alert, Box, LinearProgress, Link, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import type { PlannedSet } from 'shared/utilities/importSets';
import { useCreateStudyset } from 'state/api/studysetsAPI';
import {
    failedMediaCount,
    hasMediaLeft,
    type ImportItem,
    type RunFormat,
    useImportSetsStore,
} from 'state/stores/importSets';
import ImportResults from './ImportResults';

type MediaProgress = { done: number; total: number };

/** The progress rounded down to a quarter, so it's announced a few times. */
const atLastQuarter = ({ done, total }: MediaProgress) => ({
    done: Math.ceil((Math.floor((done * 4) / total) * total) / 4),
    total,
});

const CreatingProgress = ({
    items,
    mediaProgress,
}: {
    items: ImportItem[];
    mediaProgress: MediaProgress | null;
}) => {
    const { t } = useTranslation();
    const headingRef = useRef<HTMLHeadingElement>(null);
    // The button that was pressed is gone, so focus would be lost.
    useEffect(() => headingRef.current?.focus(), []);

    const finished = items.filter((item) => item.status !== 'pending').length;
    return (
        <>
            <Typography
                component="h2"
                variant="h6"
                ref={headingRef}
                tabIndex={-1}
                sx={{ '&:focus': { outline: 'none' } }}
            >
                {mediaProgress
                    ? t('import.mediaHeading')
                    : t('import.creatingHeading')}
            </Typography>
            <Box role="status">
                {mediaProgress ? (
                    <>
                        <VisuallyHidden>
                            {t('import.mediaHeading')}
                        </VisuallyHidden>{' '}
                        <VisuallyHidden>
                            {t(
                                'import.mediaProgress',
                                atLastQuarter(mediaProgress)
                            )}
                        </VisuallyHidden>
                    </>
                ) : (
                    t('import.progress', {
                        current: Math.min(finished + 1, items.length),
                        total: items.length,
                    })
                )}
            </Box>
            {mediaProgress && (
                <>
                    <Typography>
                        {t('import.mediaProgress', mediaProgress)}
                    </Typography>
                    <LinearProgress
                        variant="determinate"
                        value={(mediaProgress.done / mediaProgress.total) * 100}
                        aria-label={t('import.mediaHeading')}
                        sx={{ mt: 1 }}
                    />
                </>
            )}
        </>
    );
};

type Props = {
    /** This page's path. A run belongs to the page that started it. */
    origin: string;
    source: 'import' | 'textbook';
    moreLabel: string;
    /** The page's own steps, until it starts a run. */
    children: (
        start: (sets: PlannedSet[], format: RunFormat) => void,
        isRestart: boolean
    ) => ReactNode;
};

/** Creates the sets a page has planned, then shows how that went. */
const ImportRun = ({ origin, source, moreLabel, children }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { mutateAsync: createStudyset } = useCreateStudyset(source);
    const {
        status,
        items,
        mediaProgress,
        origin: runOrigin,
        start,
        retry,
        reset,
        setOpenPage,
    } = useImportSetsStore();

    // The store carries on without the page, and needs to know whether to show
    // the outcome here or in a toast.
    useEffect(() => {
        setOpenPage(origin);
        return () => {
            setOpenPage(null);
            const state = useImportSetsStore.getState();
            const anyFailed = state.items.some(
                (item) => item.status === 'failed' || failedMediaCount(item) > 0
            );
            if (state.status === 'done' && !anyFailed) state.reset();
        };
    }, [origin, setOpenPage]);

    // Whether the steps come after the results of a run.
    const [isRestart, setIsRestart] = useState(false);
    // The sets were cached before their files were added.
    const onFilesAdded = () =>
        void queryClient.invalidateQueries({ queryKey: ['studysets'] });
    const startRun = (sets: PlannedSet[], format: RunFormat) =>
        void start(sets, { format, origin }, createStudyset, onFilesAdded);

    const isOwn = runOrigin === origin;
    const onlySet = items.length === 1 ? items[0] : undefined;
    const openSetUUID =
        isOwn &&
        status === 'done' &&
        onlySet?.status === 'created' &&
        !hasMediaLeft(onlySet)
            ? onlySet.studysetUUID
            : null;
    const hasNavigated = useRef(false);
    useEffect(() => {
        if (!openSetUUID || hasNavigated.current) return;
        hasNavigated.current = true;
        void navigate(`/view/${openSetUUID}`, { state: { saved: true } });
    }, [openSetUUID, navigate]);

    if (status !== 'idle' && !isOwn && runOrigin) {
        const link = (
            <Link component={RouterLink} to={runOrigin} color="inherit">
                {t('import.elsewhereLink')}
            </Link>
        );
        // Only one run at a time, so this page waits for the other one.
        if (status === 'creating') {
            return (
                <Alert severity="info" role="status">
                    {t('import.elsewhereCreating')} {link}
                </Alert>
            );
        }
        const count = items.filter((item) => item.status === 'failed').length;
        const files = items.reduce(
            (sum, item) => sum + failedMediaCount(item),
            0
        );
        return (
            <>
                {count + files > 0 && (
                    <Alert severity="warning" role="none" sx={{ mb: 3 }}>
                        {count > 0
                            ? t('import.elsewhereFailed', { count })
                            : t('import.elsewhereMedia', { count: files })}{' '}
                        {link}
                    </Alert>
                )}
                {children(startRun, isRestart)}
            </>
        );
    }
    if (status === 'idle') {
        return children(startRun, isRestart);
    }
    if (status === 'creating' || openSetUUID) {
        return <CreatingProgress items={items} mediaProgress={mediaProgress} />;
    }
    return (
        <ImportResults
            items={items}
            moreLabel={moreLabel}
            onRetry={() => void retry(createStudyset, onFilesAdded)}
            onMore={() => {
                setIsRestart(true);
                reset();
            }}
        />
    );
};

export default ImportRun;
