import { Box, Button, Link, Typography, useTheme } from '@mui/material';
import { m } from 'framer-motion';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import {
    docsLinkProps,
    docsUrl,
    NewTabHint,
} from 'shared/components/DocsLink/DocsLink';

const SwitchCTA = () => {
    const { t } = useTranslation();
    const theme = useTheme();
    const isDark = theme.palette.mode === 'dark';
    const headingId = useId();
    const gradient = `linear-gradient(135deg, ${theme.palette.primary.light} 0%, ${theme.palette.other.accentFill.main} 100%)`;

    return (
        <Box
            component="section"
            aria-labelledby={headingId}
            sx={{
                paddingY: { xs: '4rem', md: '6rem' },
                paddingX: { xs: '1.5rem', md: '3rem' },
            }}
        >
            <m.div
                initial={{ opacity: 0, y: 1.25 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-64px' }}
                transition={{ duration: 0.5, ease: 'easeOut' }}
            >
                <Box
                    sx={{
                        maxWidth: '56rem',
                        marginX: 'auto',
                        textAlign: 'center',
                    }}
                >
                    <Typography
                        id={headingId}
                        component="h2"
                        sx={{
                            fontSize: { xs: '2rem', md: '3rem' },
                            fontWeight: 800,
                            letterSpacing: '-0.02em',
                            marginBottom: '1rem',
                            color: isDark
                                ? '#ffffff'
                                : theme.palette.text.primary,
                        }}
                    >
                        {t('landing.switching.heading')}
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: '1.125rem',
                            marginBottom: '2rem',
                            color: isDark
                                ? 'rgba(255, 255, 255, 0.65)'
                                : theme.palette.text.secondary,
                        }}
                    >
                        {t('landing.switching.body')}
                    </Typography>
                    <Button
                        component={RouterLink}
                        to="/signUp"
                        state={{ from: '/import' }}
                        sx={{
                            background: gradient,
                            color: '#3a2100',
                            fontWeight: 800,
                            fontSize: '1.0625rem',
                            textTransform: 'none',
                            paddingX: '2rem',
                            paddingY: '1rem',
                            borderRadius: '999px',
                            boxShadow: `0 0.75rem 2rem -0.375rem ${theme.palette.other.accentFill.main}66`,
                            transition:
                                'all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
                            '&:hover': {
                                transform: 'scale(1.04)',
                                filter: 'brightness(1.08)',
                                background: gradient,
                            },
                            '&:active': { transform: 'scale(0.96)' },
                        }}
                    >
                        {t('landing.switching.button')}
                    </Button>
                    <Box
                        sx={{
                            display: 'flex',
                            flexDirection: { xs: 'column', sm: 'row' },
                            alignItems: 'center',
                            justifyContent: 'center',
                            columnGap: '2rem',
                            rowGap: '0.5rem',
                            marginTop: '1.5rem',
                        }}
                    >
                        <Link
                            href={docsUrl('/compare/quizlet/')}
                            {...docsLinkProps}
                            underline="always"
                            sx={{ paddingY: '0.25rem' }}
                        >
                            {t('landing.switching.compareQuizlet')}
                            <NewTabHint />
                        </Link>
                        <Link
                            href={docsUrl('/compare/anki/')}
                            {...docsLinkProps}
                            underline="always"
                            sx={{ paddingY: '0.25rem' }}
                        >
                            {t('landing.switching.compareAnki')}
                            <NewTabHint />
                        </Link>
                    </Box>
                </Box>
            </m.div>
        </Box>
    );
};

export default SwitchCTA;
