import { useId } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useLanguageCourses } from 'state/api/textbooksAPI';
import { languageFlag } from './languageFlags';

const CourseList = styled('ul')(({ theme }) => ({
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
    listStyle: 'none',
    padding: 0,
    margin: 0,
}));

/** Leads to the language courses, on servers that have them. */
const LearnLanguage = () => {
    const { t } = useTranslation();
    const courses = useLanguageCourses();
    const headingId = useId();
    if (courses.length === 0) return null;
    return (
        <Box component="section" aria-labelledby={headingId} sx={{ mt: 3 }}>
            <Typography
                id={headingId}
                component="h2"
                variant="h6"
                sx={{ mb: 1 }}
            >
                {t('textbooks.learnLanguage')}
            </Typography>
            {/* role="list": WebKit drops the list semantics with
                list-style: none. */}
            <CourseList role="list" aria-labelledby={headingId}>
                {courses.map(({ slug, title, termLanguage }) => (
                    <li key={slug}>
                        <Button
                            component={RouterLink}
                            to={`/textbooks/${slug}`}
                            variant="outlined"
                            lang="en"
                            startIcon={languageFlag(termLanguage)}
                        >
                            {title}
                        </Button>
                    </li>
                ))}
            </CourseList>
        </Box>
    );
};

export default LearnLanguage;
