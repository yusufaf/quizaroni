import { Box, ButtonBase, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import PastaShape from 'shared/components/PastaShape/PastaShape';
import { BENT_TUBE, CONTENT, useHeadline } from '../landingStyles';
import { TUBE_WIDTH, TubeTail } from '../Tube';
import {
    FlashcardDemo,
    MatchingDemo,
    MultipleChoiceDemo,
    ReviewDemo,
    TypeWriteDemo,
} from './ModeDemos';

const MODES = [
    { key: 'flashcards', shape: 'ravioli', Demo: FlashcardDemo },
    { key: 'multipleChoice', shape: 'rigatoni', Demo: MultipleChoiceDemo },
    { key: 'matching', shape: 'farfalle', Demo: MatchingDemo },
    { key: 'typeWrite', shape: 'penne', Demo: TypeWriteDemo },
    { key: 'review', shape: 'fusilli', Demo: ReviewDemo },
] as const;

const TAIL = 130;

const ModePicker = () => {
    const { t } = useTranslation();
    const { t: tStudy } = useTranslation('study');
    const { palette } = useTheme();
    const headline = useHeadline('h2');
    const [selected, setSelected] = useState(0);
    const { Demo } = MODES[selected]!;
    const { accentFill } = palette.other;

    return (
        <Box
            component="section"
            sx={{
                ...CONTENT,
                position: 'relative',
                paddingTop: { xs: '3.25rem', md: '4.5rem' },
                paddingBottom: { xs: '3.25rem', md: '6rem' },
            }}
        >
            <Box
                aria-hidden="true"
                sx={{
                    display: 'none',
                    // Straight below the bend in the hero.
                    [BENT_TUBE]: { display: 'block' },
                    position: 'absolute',
                    top: 0,
                    left: 'calc(50% + 394px)',
                    width: TUBE_WIDTH,
                }}
            >
                <TubeTail length={TAIL} />
                <Box
                    sx={{
                        position: 'absolute',
                        top: TAIL - 2,
                        left: 36,
                        width: TUBE_WIDTH - 72,
                        height: 88,
                        boxSizing: 'border-box',
                        padding: '0.5rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        textAlign: 'center',
                        fontSize: '1.1875rem',
                        lineHeight: 1.15,
                        backgroundColor: 'background.paper',
                        border: '2px solid',
                        borderColor: 'text.primary',
                        borderTop: 0,
                        borderRadius: '0 0 0.875rem 0.875rem',
                    }}
                >
                    {t('landing.sample.definition')}
                </Box>
            </Box>

            <Box
                sx={{
                    maxWidth: '40rem',
                    marginBottom: { xs: '1.25rem', md: '2.25rem' },
                }}
            >
                <Typography variant="h2" sx={headline}>
                    {t('landing.modes.heading')}
                </Typography>
                <Typography sx={{ marginTop: '0.875rem', fontSize: '1.125em' }}>
                    {t('landing.modes.body', {
                        term: t('landing.sample.term'),
                    })}
                </Typography>
            </Box>

            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: {
                        xs: 'minmax(0, 1fr)',
                        md: 'minmax(0, 1fr) minmax(0, 1fr)',
                        lg: 'minmax(0, 1fr) 31.25rem',
                    },
                    gap: { xs: '1.125rem', md: '3rem' },
                }}
            >
                <Box
                    role="group"
                    aria-label={t('landing.modes.label')}
                    sx={{
                        display: 'flex',
                        flexDirection: { md: 'column' },
                        flexWrap: { xs: 'wrap', md: 'nowrap' },
                        gap: { xs: '0.5rem', md: 0 },
                        borderBottom: { md: 1 },
                        borderColor: { md: 'divider' },
                    }}
                >
                    {MODES.map(({ key, shape }, i) => {
                        const on = i === selected;
                        return (
                            <ButtonBase
                                key={key}
                                aria-pressed={on}
                                onClick={() => setSelected(i)}
                                sx={{
                                    flex: { xs: '1 1 30%', md: '1 1 auto' },
                                    flexDirection: { xs: 'column', md: 'row' },
                                    justifyContent: {
                                        xs: 'center',
                                        md: 'flex-start',
                                    },
                                    gap: { xs: '0.375rem', md: '1.625rem' },
                                    minHeight: { md: '6.5rem' },
                                    padding: {
                                        xs: '0.625rem 0.25rem',
                                        md: '0.75rem 1.25rem',
                                    },
                                    border: { xs: '2px solid', md: 0 },
                                    borderTop: { md: 1 },
                                    borderColor: {
                                        xs: 'divider',
                                        md: 'divider',
                                    },
                                    borderRadius: { xs: '0.625rem', md: 0 },
                                    textAlign: { xs: 'center', md: 'left' },
                                    fontFamily: 'inherit',
                                    color: on
                                        ? accentFill.contrastText
                                        : 'text.primary',
                                    backgroundColor: on
                                        ? accentFill.main
                                        : 'transparent',
                                    '--pasta-bg': on
                                        ? accentFill.main
                                        : palette.background.default,
                                    '&:hover': on
                                        ? {}
                                        : { backgroundColor: 'action.hover' },
                                    '&.Mui-focusVisible': { zIndex: 1 },
                                    '& svg': {
                                        width: { xs: '3.25rem', md: '4.75rem' },
                                        height: {
                                            xs: '3.25rem',
                                            md: '4.75rem',
                                        },
                                    },
                                }}
                            >
                                <PastaShape name={shape} />
                                <span>
                                    <Box
                                        component="span"
                                        sx={{
                                            display: 'block',
                                            fontWeight: { xs: 600, md: 700 },
                                            fontSize: {
                                                xs: '0.9375rem',
                                                md: '1.5rem',
                                            },
                                            lineHeight: 1.2,
                                        }}
                                    >
                                        {tStudy(`modes.${key}.title`)}
                                    </Box>
                                    <Box
                                        component="span"
                                        sx={{
                                            display: {
                                                xs: 'none',
                                                md: 'block',
                                            },
                                            fontSize: '1.0625rem',
                                        }}
                                    >
                                        {t(`landing.pasta.${shape}`)}
                                    </Box>
                                </span>
                            </ButtonBase>
                        );
                    })}
                </Box>
                <Box
                    sx={{
                        boxSizing: 'border-box',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '1rem',
                        minHeight: { xs: '21rem', md: '26.25rem' },
                        padding: { xs: '1.25rem', md: '1.875rem' },
                        backgroundColor: 'background.paper',
                        border: '2px solid',
                        borderColor: 'text.primary',
                        borderRadius: '0.875rem',
                    }}
                >
                    <Demo />
                </Box>
            </Box>
        </Box>
    );
};

export default ModePicker;
