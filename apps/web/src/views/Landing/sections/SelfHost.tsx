import { Box, Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
    docsLinkProps,
    docsUrl,
    NewTabHint,
} from 'shared/components/DocsLink/DocsLink';
import { CONTENT, useHeadline } from '../landingStyles';

const SelfHost = () => {
    const { t } = useTranslation();
    const headline = useHeadline('h2');

    return (
        <Box
            component="section"
            sx={{
                ...CONTENT,
                paddingY: { xs: '3.25rem', md: '6rem' },
                display: 'grid',
                gridTemplateColumns: {
                    xs: 'minmax(0, 1fr)',
                    md: 'minmax(0, 7fr) minmax(0, 5fr)',
                },
                gap: { xs: '2rem', md: '5rem' },
                alignItems: 'start',
            }}
        >
            <Box>
                <Typography variant="h2" sx={headline}>
                    {t('landing.selfHost.heading')}
                </Typography>
                <Typography
                    sx={{
                        marginTop: '1rem',
                        maxWidth: '37.5rem',
                        fontSize: '1.125em',
                    }}
                >
                    {t('landing.selfHost.body')}
                </Typography>
                <Link
                    href={docsUrl('/self-host/')}
                    {...docsLinkProps}
                    color="inherit"
                    underline="always"
                    sx={{
                        display: 'inline-block',
                        marginTop: '1.25rem',
                        paddingY: '0.625rem',
                        fontWeight: 600,
                        fontSize: '1.125rem',
                    }}
                >
                    {t('landing.selfHost.link')}
                    <NewTabHint />
                </Link>
            </Box>
            <Box sx={{ paddingTop: { md: '0.5rem' } }}>
                <Typography
                    component="h3"
                    sx={{
                        fontWeight: 700,
                        fontSize: '1.45em',
                        lineHeight: 1.3,
                    }}
                >
                    {t('landing.selfHost.offlineHeading')}
                </Typography>
                <Typography
                    sx={{ marginTop: '0.625rem', fontSize: '1.0625em' }}
                >
                    {t('landing.selfHost.offlineBody')}
                </Typography>
            </Box>
        </Box>
    );
};

export default SelfHost;
