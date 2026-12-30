import { Box, Button, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useLanguageCourses } from 'state/api/textbooksAPI';

/** Leads to the language courses, on servers that have them. */
const LearnLanguage = () => {
    const { t } = useTranslation();
    const courses = useLanguageCourses();
    if (courses.length === 0) return null;
    return (
        <Box component="section" sx={{ mt: 3 }}>
            <Typography component="h2" variant="h6" sx={{ mb: 1 }}>
                {t('textbooks.learnLanguage')}
            </Typography>
            <Box
                component="ul"
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 1,
                    listStyle: 'none',
                    p: 0,
                    m: 0,
                }}
            >
                {courses.map(({ slug, title }) => (
                    <li key={slug}>
                        <Button
                            component={RouterLink}
                            to={`/textbooks/${slug}`}
                            variant="outlined"
                            lang="en"
                        >
                            {title}
                        </Button>
                    </li>
                ))}
            </Box>
        </Box>
    );
};

export default LearnLanguage;
