import { Alert, Button } from '@mui/material';
import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { LoadingIndicator } from 'shared/components';

/** What to show while there's no data: loading, offline or failed. */
const TextbooksUnavailable = ({
    query,
}: {
    query: Pick<UseQueryResult, 'isError' | 'isPaused' | 'refetch'>;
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
                    onClick={() => void query.refetch()}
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
