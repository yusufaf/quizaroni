import { Container, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import ImportFlow from 'components/ImportFlow/ImportFlow';
import useBrowserTitle from 'hooks/useBrowserTitle';
import ExportGuides from './ExportGuides';
import ImportRun from './ImportRun';
import NewSetsPanel from './NewSetsPanel';
import TextbookCard from './TextbookCard';

const Import = () => {
    const { t } = useTranslation();
    useBrowserTitle(t('pageTitles.import'));

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Typography variant="h4" component="h1">
                {t('import.title')}
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
                {t('import.intro')}
            </Typography>
            <ImportRun
                origin="/import"
                source="import"
                moreLabel={t('import.importMore')}
            >
                {(start) => (
                    <ImportFlow
                        mode="create"
                        renderConfirm={(preview) => (
                            <NewSetsPanel
                                preview={preview}
                                onCreate={(sets) => start(sets, preview.format)}
                            />
                        )}
                        inputFooter={
                            <>
                                <TextbookCard />
                                <ExportGuides />
                            </>
                        }
                    />
                )}
            </ImportRun>
        </Container>
    );
};

export default Import;
