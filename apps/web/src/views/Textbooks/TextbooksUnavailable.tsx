import type { RefObject } from 'react';
import { Alert, Button } from '@mui/material';
import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { LoadingIndicator } from 'shared/components';

/** What to show while there's no data: loading, offline or failed. */
const TextbooksUnavailable = ({
    query,
    headingRef,
}: {
    query: Pick<UseQueryResult, 'isError' | 'isPaused' | 'refetch'>;
    /** The page's heading, which outlasts the Retry button. */
    headingRef: RefObject<HTMLHeadingElement>;
}) => {
    const { t } = useTranslation();
    if (query.isPaused) {
        return <Alert severity="warning">{t('textbooks.offline')}</Alert>;
    }
    if (!query.isError) return <LoadingIndicator />;
    return (
        <Alert
            severity="error"
            action={
                <Button
                    color="inherit"
                    size="small"
                    onClick={() => {
                        headingRef.current?.focus();
                        void query.refetch();
                    }}
                >
                    {t('import.retry')}
                </Button>
            }
        >
            {t('textbooks.loadFailed')}
        </Alert>
    );
};

export default TextbooksUnavailable;
