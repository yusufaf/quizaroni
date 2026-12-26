import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Alert, Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import type { PlannedSet } from 'shared/utilities/importSets';
import { useCreateStudyset } from 'state/api/studysetsAPI';
import {
    type ImportItem,
    type RunFormat,
    useImportSetsStore,
} from 'state/stores/importSets';
import ImportResults from './ImportResults';

const CreatingProgress = ({ items }: { items: ImportItem[] }) => {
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
                {t('import.creatingHeading')}
            </Typography>
            <Typography role="status">
                {t('import.progress', {
                    current: Math.min(finished + 1, items.length),
                    total: items.length,
                })}
            </Typography>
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
    const { mutateAsync: createStudyset } = useCreateStudyset(source);
    const {
        status,
        items,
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
                (item) => item.status === 'failed'
            );
            if (state.status === 'done' && !anyFailed) state.reset();
        };
    }, [origin, setOpenPage]);

    // Whether the steps come after the results of a run.
    const [isRestart, setIsRestart] = useState(false);
    const startRun = (sets: PlannedSet[], format: RunFormat) =>
        void start(sets, { format, origin }, createStudyset);

    const isOwn = runOrigin === origin;
    const onlySet = items.length === 1 ? items[0] : undefined;
    const openSetUUID =
        isOwn && status === 'done' && onlySet?.status === 'created'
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
        return (
            <>
                {count > 0 && (
                    <Alert severity="warning" role="none" sx={{ mb: 3 }}>
                        {t('import.elsewhereFailed', { count })} {link}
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
        return <CreatingProgress items={items} />;
    }
    return (
        <ImportResults
            items={items}
            moreLabel={moreLabel}
            onRetry={() => void retry(createStudyset)}
            onMore={() => {
                setIsRestart(true);
                reset();
            }}
        />
    );
};

export default ImportRun;
