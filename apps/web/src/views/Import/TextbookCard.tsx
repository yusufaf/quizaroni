import { MenuBook } from '@mui/icons-material';
import { Button, Paper, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useTextbooksEnabled } from 'state/api/textbooksAPI';

/** Points to the textbooks, on servers that have them. */
const TextbookCard = () => {
    const { t } = useTranslation();
    if (!useTextbooksEnabled()) return null;
    return (
        <Paper component="section" variant="outlined" sx={{ p: 2, mt: 5 }}>
            <Typography component="h2" variant="h6">
                {t('textbooks.start')}
            </Typography>
            <Typography variant="body2" sx={{ mt: 1, mb: 2 }}>
                {t('textbooks.intro')}
            </Typography>
            <Button
                component={RouterLink}
                to="/textbooks"
                variant="outlined"
                startIcon={<MenuBook />}
            >
                {t('textbooks.browse')}
            </Button>
        </Paper>
    );
};

export default TextbookCard;
