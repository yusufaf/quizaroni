import { Box, Paper, Typography } from '@mui/material';
import type { ParseKeys } from 'i18next';
import { useTranslation } from 'react-i18next';

type Guide = {
    id: string;
    titleKey: ParseKeys<'common'>;
    stepsKey: ParseKeys<'common'>;
    missingKey: ParseKeys<'common'>;
};

// Translators: people read these steps next to the other app, in their own
// language. Quote each app's own localized menu names (Anki's German menu says
// "Datei > Exportieren", not a translation of "File > Export").
const GUIDES: Guide[] = [
    {
        id: 'quizlet',
        titleKey: 'import.guides.quizlet.title',
        stepsKey: 'import.guides.quizlet.steps',
        missingKey: 'import.guides.quizlet.missing',
    },
    {
        id: 'anki',
        titleKey: 'import.guides.anki.title',
        stepsKey: 'import.guides.anki.steps',
        missingKey: 'import.guides.anki.missing',
    },
    {
        id: 'obsidian',
        titleKey: 'import.guides.obsidian.title',
        stepsKey: 'import.guides.obsidian.steps',
        missingKey: 'import.guides.obsidian.missing',
    },
];

const ExportGuides = () => {
    const { t } = useTranslation();
    return (
        <Box component="section" sx={{ mt: 5 }}>
            <Typography component="h2" variant="h6" gutterBottom>
                {t('import.guides.heading')}
            </Typography>
            <Box
                sx={{
                    display: 'grid',
                    gap: 2,
                    gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' },
                }}
            >
                {GUIDES.map(({ id, titleKey, stepsKey, missingKey }) => (
                    <Paper key={id} variant="outlined" sx={{ p: 2 }}>
                        <Typography component="h3" variant="subtitle1">
                            {t(titleKey)}
                        </Typography>
                        <Typography variant="body2" sx={{ mt: 1 }}>
                            {t(stepsKey)}
                        </Typography>
                        <Typography variant="body2" sx={{ mt: 1.5 }}>
                            <strong>{t('import.guides.notIncluded')}</strong>
                            <br />
                            {t(missingKey)}
                        </Typography>
                    </Paper>
                ))}
            </Box>
        </Box>
    );
};

export default ExportGuides;
