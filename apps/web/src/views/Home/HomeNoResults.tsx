import { SearchOff } from '@mui/icons-material';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

// Also the data grid's overlay, which sits inside role="grid". That role
// allows no headings, buttons or links, so keep this to plain text.
const HomeNoResults = () => {
    const { t } = useTranslation();

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '1rem',
                height: '100%',
                padding: '3rem 2rem',
                textAlign: 'center',
            }}
        >
            <SearchOff sx={{ fontSize: '3rem', opacity: 0.3 }} />
            <Typography component="div" variant="h6" color="text.secondary">
                {t('home.noResultsTitle')}
            </Typography>
            <Typography component="div" variant="body2" color="text.secondary">
                {t('home.noResultsBody')}
            </Typography>
        </Box>
    );
};

export default HomeNoResults;
