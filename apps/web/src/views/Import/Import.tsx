import { useEffect, useRef } from 'react';
import { Container, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import ImportFlow from 'components/ImportFlow/ImportFlow';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { useCreateStudyset } from 'state/api/studysetsAPI';
import { type ImportItem, useImportSetsStore } from 'state/stores/importSets';
import ExportGuides from './ExportGuides';
import ImportResults from './ImportResults';
import NewSetsPanel from './NewSetsPanel';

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

const Import = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    useBrowserTitle(t('pageTitles.import'));
    const { mutateAsync: createStudyset } = useCreateStudyset('import');
    const { status, items, start, retry, reset, setPageOpen } =
        useImportSetsStore();

    // The store carries on without the page, and needs to know whether to show
    // the outcome here or in a toast.
    useEffect(() => {
        setPageOpen(true);
        return () => {
            setPageOpen(false);
            const state = useImportSetsStore.getState();
            const anyFailed = state.items.some(
                (item) => item.status === 'failed'
            );
            if (state.status === 'done' && !anyFailed) state.reset();
        };
    }, [setPageOpen]);

    const onlySet = items.length === 1 ? items[0] : undefined;
    const openSetUUID =
        status === 'done' && onlySet?.status === 'created'
            ? onlySet.studysetUUID
            : null;
    const hasNavigated = useRef(false);
    useEffect(() => {
        if (!openSetUUID || hasNavigated.current) return;
        hasNavigated.current = true;
        void navigate(`/view/${openSetUUID}`, { state: { saved: true } });
    }, [openSetUUID, navigate]);

    let step;
    if (status === 'idle') {
        step = (
            <ImportFlow
                mode="create"
                renderConfirm={(preview) => (
                    <NewSetsPanel
                        preview={preview}
                        onCreate={(sets) =>
                            void start(sets, preview.format, createStudyset)
                        }
                    />
                )}
                inputFooter={<ExportGuides />}
            />
        );
    } else if (status === 'creating' || openSetUUID) {
        step = <CreatingProgress items={items} />;
    } else {
        step = (
            <ImportResults
                items={items}
                onRetry={() => void retry(createStudyset)}
                onImportMore={reset}
            />
        );
    }

    return (
        <Container component="main" maxWidth="md" sx={{ py: 4 }}>
            <Typography variant="h4" component="h1">
                {t('import.title')}
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
                {t('import.intro')}
            </Typography>
            {step}
        </Container>
    );
};

export default Import;
