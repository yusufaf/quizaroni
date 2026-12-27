import { Box, Button, Link, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import {
    docsLinkProps,
    docsUrl,
    NewTabHint,
} from 'shared/components/DocsLink/DocsLink';
import { CONTENT, useHeadline } from '../landingStyles';

const Closing = () => {
    const { t } = useTranslation();
    const { palette } = useTheme();
    const headline = useHeadline('closing');
    const dark = palette.mode === 'dark';
    const ink = dark ? palette.text.primary : palette.background.paper;

    return (
        <Box
            component="section"
            sx={{
                backgroundColor: dark ? 'background.paper' : 'text.primary',
                color: ink,
            }}
        >
            <Box
                sx={{
                    ...CONTENT,
                    paddingY: { xs: '2.75rem', md: '4rem' },
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1.75rem',
                }}
            >
                <Typography variant="h2" sx={headline}>
                    {t('landing.closing.heading')}
                </Typography>
                <Button
                    component={RouterLink}
                    to="/signUp"
                    state={{ from: '/create' }}
                    variant="contained"
                    sx={{
                        minHeight: '3.25rem',
                        paddingX: '1.625rem',
                        fontSize: '1.0625rem',
                        '&.Mui-focusVisible': { outlineColor: ink },
                        ...(palette.other.highContrast && {
                            border: '2px solid',
                        }),
                    }}
                >
                    {t('landing.hero.createCta')}
                </Button>
                <Box
                    sx={{
                        flexBasis: '100%',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.25rem 1.75rem',
                    }}
                >
                    <Link
                        href={docsUrl('/compare/quizlet/')}
                        {...docsLinkProps}
                        color="inherit"
                        underline="always"
                        sx={{ paddingY: '0.75rem' }}
                    >
                        {t('landing.closing.compareQuizlet')}
                        <NewTabHint />
                    </Link>
                    <Link
                        href={docsUrl('/compare/anki/')}
                        {...docsLinkProps}
                        color="inherit"
                        underline="always"
                        sx={{ paddingY: '0.75rem' }}
                    >
                        {t('landing.closing.compareAnki')}
                        <NewTabHint />
                    </Link>
                </Box>
            </Box>
        </Box>
    );
};

export default Closing;
