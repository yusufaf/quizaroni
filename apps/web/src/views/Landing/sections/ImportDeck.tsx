import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { CONTENT, useHeadline } from '../landingStyles';
import { TubePiece } from '../Tube';

const ImportDeck = () => {
    const { t } = useTranslation();
    const headline = useHeadline('h2');
    const termLanguage = t('landing.sample.termLanguage');
    const pairs = [
        [t('landing.sample.pair1Term'), t('landing.sample.pair1Definition')],
        [t('landing.sample.pair2Term'), t('landing.sample.pair2Definition')],
        [t('landing.sample.pair3Term'), t('landing.sample.pair3Definition')],
        [t('landing.sample.pair4Term'), t('landing.sample.pair4Definition')],
    ] as const;

    return (
        <Box
            component="section"
            sx={{
                backgroundColor: 'background.paper',
                borderY: 1,
                borderColor: 'divider',
            }}
        >
            <Box
                sx={{
                    ...CONTENT,
                    paddingY: { xs: '3.25rem', md: '6rem' },
                    display: 'flex',
                    flexDirection: 'column',
                    gap: { xs: '1.75rem', md: '3rem' },
                }}
            >
                <Box sx={{ maxWidth: '51.25rem' }}>
                    <Typography variant="h2" sx={headline}>
                        {t('landing.import.heading')}
                    </Typography>
                    <Typography
                        sx={{ marginTop: '0.875rem', fontSize: '1.125em' }}
                    >
                        {t('landing.import.body')}
                    </Typography>
                </Box>
                {/* The cards below say the same to a screen reader. */}
                <Box
                    sx={{
                        display: 'flex',
                        flexDirection: { xs: 'column', md: 'row' },
                        alignItems: 'center',
                        gap: { xs: 0, md: '2.25rem' },
                    }}
                >
                    <Box
                        aria-hidden="true"
                        sx={{
                            boxSizing: 'border-box',
                            flex: { md: '1 1 0' },
                            width: { xs: '100%', md: 'auto' },
                            minWidth: 0,
                            display: 'grid',
                            gridTemplateColumns: 'auto 1fr',
                            columnGap: '2rem',
                            padding: '1.625rem 1.75rem',
                            borderRadius: '0.875rem',
                            color: 'other.codeFg',
                            backgroundColor: 'other.codeBg',
                            fontFamily: 'ui-monospace, Consolas, monospace',
                            fontSize: { xs: '1rem', md: '1.125rem' },
                            lineHeight: 1.9,
                        }}
                    >
                        {pairs.flatMap(([term, definition]) => [
                            <span key={term}>{term}</span>,
                            <span key={definition}>{definition}</span>,
                        ])}
                    </Box>
                    <TubePiece
                        sx={{
                            width: { xs: '9.4rem', md: '13.125rem' },
                            transform: { xs: 'rotate(90deg)', md: 'none' },
                            marginY: { xs: '1.75rem', md: 0 },
                        }}
                    />
                    <Box
                        component="ul"
                        sx={{
                            flex: { md: '1 1 0' },
                            width: { xs: '100%', md: 'auto' },
                            minWidth: 0,
                            margin: 0,
                            padding: 0,
                            listStyle: 'none',
                            display: 'grid',
                            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                            gap: '0.75rem',
                        }}
                    >
                        {pairs.map(([term, definition]) => (
                            <Box
                                component="li"
                                key={term}
                                sx={{
                                    padding: '0.875rem 1rem',
                                    border: '2px solid',
                                    borderColor: 'text.primary',
                                    borderRadius: '0.875rem',
                                }}
                            >
                                <Typography
                                    lang={termLanguage}
                                    sx={{ fontWeight: 700 }}
                                >
                                    {term}
                                </Typography>
                                <Typography sx={{ color: 'text.secondary' }}>
                                    {definition}
                                </Typography>
                            </Box>
                        ))}
                    </Box>
                </Box>
                <Typography sx={{ maxWidth: '51.25rem', fontSize: '1.0625em' }}>
                    {t('landing.import.files')}
                </Typography>
            </Box>
        </Box>
    );
};

export default ImportDeck;
