import { Add, MenuBook, Style, UploadFile } from '@mui/icons-material';
import { Box, Button, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useTextbooksEnabled } from 'state/api/textbooksAPI';

const HomeEmptyState = () => {
    const { t } = useTranslation();
    const textbooksEnabled = useTextbooksEnabled();

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '1.5rem',
                padding: '4rem 2rem',
            }}
        >
            <Style sx={{ fontSize: '4rem', opacity: 0.3 }} />
            <Typography component="h3" variant="h6" color="text.secondary">
                {t('home.noStudySetsTitle')}
            </Typography>
            <Typography
                variant="body2"
                color="text.secondary"
                sx={{ maxWidth: '30rem', textAlign: 'center' }}
            >
                {t('home.noStudySetsBody')}
            </Typography>
            <Box
                sx={{
                    display: 'flex',
                    flexDirection: { xs: 'column', sm: 'row' },
                    gap: '1rem',
                }}
            >
                <Button
                    component={RouterLink}
                    to="/create"
                    variant="contained"
                    size="large"
                    startIcon={<Add />}
                >
                    {t('home.createFirstStudySet')}
                </Button>
                <Button
                    component={RouterLink}
                    to="/import"
                    variant="outlined"
                    size="large"
                    startIcon={<UploadFile />}
                >
                    {t('create.importCards')}
                </Button>
                {textbooksEnabled && (
                    <Button
                        component={RouterLink}
                        to="/textbooks"
                        variant="outlined"
                        size="large"
                        startIcon={<MenuBook />}
                    >
                        {t('textbooks.start')}
                    </Button>
                )}
            </Box>
        </Box>
    );
};

export default HomeEmptyState;
