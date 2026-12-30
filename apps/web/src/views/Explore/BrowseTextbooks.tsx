import { MenuBook } from '@mui/icons-material';
import { Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useTextbooksEnabled } from 'state/api/textbooksAPI';

/** Leads to the textbooks, on servers that have them. */
const BrowseTextbooks = () => {
    const { t } = useTranslation();
    if (!useTextbooksEnabled()) return null;
    return (
        <Button
            component={RouterLink}
            to="/textbooks"
            startIcon={<MenuBook />}
            sx={{ mt: 2 }}
        >
            {t('textbooks.browse')}
        </Button>
    );
};

export default BrowseTextbooks;
