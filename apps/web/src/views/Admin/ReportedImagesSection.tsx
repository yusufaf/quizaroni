import { useRef, useState } from 'react';
import {
    Alert,
    Button,
    Chip,
    Link,
    Paper,
    Stack,
    Typography,
} from '@mui/material';
import { NewTabHint } from 'components/DocsLink/DocsLink';
import { useTranslation } from 'react-i18next';
import {
    type ReportedImage,
    useDecideReportedImage,
    useReportedImages,
} from 'state/api/adminAPI';

// Images people reported in image search (#900). Deciding keeps an image in the
// list, so the decision can be changed.
const ReportedImagesSection = () => {
    const { t } = useTranslation('admin');
    const images = useReportedImages();
    const decide = useDecideReportedImage();
    const headingRef = useRef<HTMLHeadingElement>(null);
    const [done, setDone] = useState('');

    const choose = (id: number, action: 'hide' | 'show') => {
        if (decide.isPending) return;
        setDone('');
        decide.mutate(
            { pageId: id, action },
            {
                onSuccess: () => {
                    setDone(
                        t(
                            action === 'hide'
                                ? 'imageReports.nowHidden'
                                : 'imageReports.nowShown',
                            { id }
                        )
                    );
                    // The button that was pressed goes away.
                    headingRef.current?.focus();
                },
            }
        );
    };

    const actionButton = (
        id: number,
        action: 'hide' | 'show',
        label: string
    ) => (
        <Button
            size="small"
            color={action === 'hide' ? 'error' : 'primary'}
            aria-disabled={decide.isPending}
            onClick={() => choose(id, action)}
            aria-label={t('imageReports.actionFor', { action: label, id })}
        >
            {label}
        </Button>
    );

    const item = ({ pageId: id, state, reportedAt }: ReportedImage) => (
        <Paper key={id} variant="outlined" sx={{ p: 2 }} component="li">
            <Stack spacing={1}>
                <Stack
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    flexWrap="wrap"
                    useFlexGap
                >
                    <Link
                        href={`https://commons.wikimedia.org/?curid=${id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        {t('imageReports.image', { id })}
                        <NewTabHint />
                    </Link>
                    <Chip size="small" label={t(`imageReports.${state}`)} />
                </Stack>
                <Typography variant="body2">
                    {t('imageReports.reportedOn', {
                        date: new Date(reportedAt).toLocaleString(),
                    })}
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {state === 'reported' &&
                        actionButton(id, 'hide', t('imageReports.keepHidden'))}
                    {state === 'allowed' &&
                        actionButton(id, 'hide', t('imageReports.hide'))}
                    {state !== 'allowed' &&
                        actionButton(id, 'show', t('imageReports.show'))}
                </Stack>
            </Stack>
        </Paper>
    );

    const list = () => {
        if (images.isPending) return <Typography>{t('loading')}</Typography>;
        if (images.isError) {
            return (
                <Alert severity="error" role="alert">
                    {t('loadFailed')}
                </Alert>
            );
        }
        if (images.data.length === 0) {
            return <Typography>{t('imageReports.empty')}</Typography>;
        }
        return (
            <Stack
                component="ul"
                spacing={2}
                sx={{ listStyle: 'none', p: 0, m: 0 }}
            >
                {images.data.map(item)}
            </Stack>
        );
    };

    return (
        <Stack
            spacing={2}
            component="section"
            aria-labelledby="admin-image-reports"
        >
            <Typography
                variant="h5"
                component="h2"
                id="admin-image-reports"
                ref={headingRef}
                tabIndex={-1}
                sx={{ outline: 'none' }}
            >
                {t('imageReports.title')}
            </Typography>
            <Typography variant="body2">{t('imageReports.intro')}</Typography>
            <Typography role="status" variant="body2">
                {done}
            </Typography>
            {decide.isError && (
                <Alert severity="error" role="alert">
                    {t('reports.failed')}
                </Alert>
            )}
            {list()}
        </Stack>
    );
};

export default ReportedImagesSection;
