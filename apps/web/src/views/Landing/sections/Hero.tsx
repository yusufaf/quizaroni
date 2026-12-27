import { Box, Button, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { AnimatePresence, m } from 'framer-motion';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import {
    BENT_TUBE,
    CONTENT,
    useHeadline,
    useHeroColors,
} from '../landingStyles';
import { TubeEnd } from '../Tube';

// How far the card goes to be hidden inside a tube.
const TRAVEL = '23.25rem';
const INSIDE_SCALE = 0.66;
const BEND = { radius: 170, drop: 640 };

const Hero = () => {
    const { t } = useTranslation();
    const theme = useTheme();
    const headline = useHeadline('h1');
    const colors = useHeroColors();
    const [index, setIndex] = useState(0);
    const [answered, setAnswered] = useState(false);

    const cards = [
        {
            term: t('landing.sample.term'),
            termLanguage: t('landing.sample.termLanguage'),
            definition: t('landing.sample.definition'),
        },
        { term: 'H₂SO₄', definition: t('landing.sample.acid') },
        {
            term: t('landing.sample.mitosis'),
            definition: t('landing.sample.mitosisDefinition'),
        },
    ];
    const card = cards[index % cards.length]!;

    const press = () => {
        if (answered) setIndex(index + 1);
        setAnswered(!answered);
    };

    const face = {
        gridArea: '1 / 1',
        boxSizing: 'border-box',
        width: '20rem',
        minHeight: '9.5rem',
        padding: '0.875rem 1.125rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        fontSize: `${1.8125 * (theme.typography.fontSize / 15)}rem`,
        lineHeight: 1.2,
        border: '2px solid',
        borderRadius: '0.875rem',
        overflowWrap: 'anywhere',
        hyphens: 'auto',
    } as const;

    const primary = {
        minHeight: '3rem',
        paddingX: '1.625rem',
        fontSize: '1.0625rem',
        color: colors.buttonText,
        backgroundColor: colors.button,
        '&:hover': {
            color: colors.buttonText,
            backgroundColor: colors.buttonHover,
        },
        '&.Mui-focusVisible': { outlineColor: colors.ink },
    } as const;

    // Drawn at full size and shrunk as one piece on small screens.
    const at = (side: 'left' | 'right', zIndex: number) =>
        ({
            position: 'absolute',
            left: side === 'left' ? 'calc(50% - 232px)' : 'calc(50% + 232px)',
            top: '50%',
            width: 0,
            height: 0,
            zIndex,
            ...(side === 'left' && { transform: 'scaleX(-1)' }),
        }) as const;

    const tubes = (layer: 'inside' | 'outside', zIndex: number) => (
        <>
            <Box sx={at('left', zIndex)}>
                <TubeEnd layer={layer} length={1100} />
            </Box>
            <Box sx={at('right', zIndex)}>
                <TubeEnd
                    layer={layer}
                    length={1100}
                    sx={{ [BENT_TUBE]: { display: 'none' } }}
                />
                <TubeEnd
                    layer={layer}
                    length={110}
                    bend={BEND}
                    sx={{ display: 'none', [BENT_TUBE]: { display: 'block' } }}
                />
            </Box>
        </>
    );

    return (
        <Box
            component="section"
            sx={{
                position: 'relative',
                overflow: 'hidden',
                backgroundColor: colors.field,
                color: colors.ink,
                paddingTop: { xs: '2.25rem', md: '4rem' },
                paddingBottom: { xs: '2.5rem', md: '4.5rem' },
            }}
        >
            <Box
                sx={{
                    ...CONTENT,
                    position: 'relative',
                    zIndex: 4,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: { xs: '1.125rem', md: '1.5rem' },
                }}
            >
                <Typography variant="h1" sx={headline}>
                    {t('landing.hero.headlineTop')}{' '}
                    <Box component="span" sx={{ display: 'block' }}>
                        {t('landing.hero.headlineBottom')}
                    </Box>
                </Typography>
                <Box
                    sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '1.25rem 3rem',
                    }}
                >
                    <Typography
                        sx={{
                            maxWidth: '37.5rem',
                            fontSize: { xs: '1.125em', md: '1.25em' },
                            lineHeight: 1.45,
                        }}
                    >
                        {t('landing.hero.body')}
                    </Typography>
                    <Box
                        sx={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '0.75rem',
                        }}
                    >
                        <Button
                            component={RouterLink}
                            to="/signUp"
                            state={{ from: '/create' }}
                            variant="contained"
                            sx={{ ...primary, minHeight: '3.25rem' }}
                        >
                            {t('landing.hero.createCta')}
                        </Button>
                        <Button
                            component={RouterLink}
                            to="/signUp"
                            state={{ from: '/import' }}
                            variant="outlined"
                            sx={{
                                minHeight: '3.25rem',
                                paddingX: '1.5rem',
                                fontSize: '1.0625rem',
                                borderWidth: 2,
                                borderColor: colors.ink,
                                color: colors.ink,
                                '&:hover': {
                                    borderWidth: 2,
                                    borderColor: colors.ink,
                                    backgroundColor: colors.ink,
                                    color: colors.field,
                                },
                                '&.Mui-focusVisible': {
                                    outlineColor: colors.ink,
                                },
                            }}
                        >
                            {t('landing.hero.importCta')}
                        </Button>
                    </Box>
                </Box>
            </Box>

            <Box
                sx={{
                    '--tube-scale': { xs: '0.66', sm: '1' },
                    // Scaling leaves the full height behind, so pull it in.
                    marginTop: { xs: '-1.25rem', sm: '1.5rem' },
                    marginBottom: { xs: '-1.75rem', sm: '1.25rem' },
                    transform: 'scale(var(--tube-scale))',
                }}
            >
                <Box
                    sx={{
                        position: 'relative',
                        display: 'grid',
                        justifyContent: 'center',
                        alignItems: 'center',
                        minHeight: '17.5rem',
                    }}
                >
                    {tubes('inside', 1)}
                    <Box
                        aria-live="polite"
                        sx={{
                            display: 'grid',
                            position: 'relative',
                            zIndex: 2,
                        }}
                    >
                        {/* Both sides hold the space, so turning the card
                            never moves the page. */}
                        {[card.term, card.definition].map((text) => (
                            <Box
                                key={text}
                                aria-hidden="true"
                                sx={{ ...face, visibility: 'hidden' }}
                            >
                                {text}
                            </Box>
                        ))}
                        <AnimatePresence mode="wait" initial={false}>
                            <Box
                                component={m.div}
                                key={`${index}-${answered}`}
                                data-testid="hero-card"
                                lang={answered ? undefined : card.termLanguage}
                                initial={{
                                    x: `-${TRAVEL}`,
                                    scale: INSIDE_SCALE,
                                }}
                                animate={{
                                    x: '0rem',
                                    scale: 1,
                                    transition: {
                                        duration: 0.3,
                                        ease: [0.1, 0.6, 0.3, 1],
                                    },
                                }}
                                exit={{
                                    x: TRAVEL,
                                    scale: INSIDE_SCALE,
                                    transition: {
                                        duration: 0.28,
                                        ease: [0.5, 0, 0.9, 0.5],
                                    },
                                }}
                                sx={{
                                    ...face,
                                    color: 'text.primary',
                                    backgroundColor: 'background.paper',
                                    borderColor:
                                        theme.palette.mode === 'dark' &&
                                        !theme.palette.other.highContrast
                                            ? 'text.disabled'
                                            : 'text.primary',
                                    fontWeight: answered ? 400 : 700,
                                }}
                            >
                                {answered ? card.definition : card.term}
                            </Box>
                        </AnimatePresence>
                    </Box>
                    {tubes('outside', 3)}
                </Box>
            </Box>

            <Box
                sx={{
                    position: 'relative',
                    zIndex: 4,
                    display: 'flex',
                    justifyContent: 'center',
                }}
            >
                <Button variant="contained" onClick={press} sx={primary}>
                    {answered
                        ? t('landing.card.next')
                        : t('landing.card.showDefinition')}
                </Button>
            </Box>
        </Box>
    );
};

export default Hero;
