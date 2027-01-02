import { useId } from 'react';
import { Box, type Theme, Typography, useMediaQuery } from '@mui/material';
import type { ExploreSetSummary } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { useDisplayFont } from 'shared/hooks/useDisplayFont';
import { fontScale } from 'views/ViewStudySet/layout';
import PastaShelf from './PastaShelf';
import SetCardContent from './SetCardContent';

type Props = {
    username: string;
    sets: ExploreSetSummary[];
    canSave: boolean;
};

const PREVIEWS = 2;
const RADIUS = '0.875rem';

/** The sets the author picked, standing on one shelf. */
const TrophyCase = ({ username, sets, canSave }: Props) => {
    const { t } = useTranslation('publicProfile');
    const headingId = useId();
    const displayFont = useDisplayFont();
    const isPhone = useMediaQuery((theme: Theme) =>
        theme.breakpoints.down('sm')
    );

    return (
        <Box component="section" aria-labelledby={headingId}>
            <Box
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'baseline',
                    gap: '0 0.875rem',
                    mb: 1.5,
                }}
            >
                <Typography
                    component="h2"
                    id={headingId}
                    sx={(theme) => ({
                        ...displayFont,
                        fontSize: `${1.75 * fontScale(theme)}rem`,
                        lineHeight: 1.15,
                    })}
                >
                    {t('trophyCase')}
                </Typography>
                <Typography
                    color="text.secondary"
                    sx={{ overflowWrap: 'anywhere' }}
                >
                    {t('page.pickedBy', { username })}
                </Typography>
            </Box>
            {/* Side by side where three fit, otherwise one stack. */}
            <Box
                component="ul"
                role="list"
                sx={(theme) => ({
                    listStyle: 'none',
                    m: 0,
                    p: 0,
                    mx: '0.625rem',
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr)',
                    '& > li': {
                        position: 'relative',
                        boxSizing: 'border-box',
                        minWidth: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem',
                        padding: '0.75rem 1rem',
                        background: theme.palette.background.paper,
                        border: `1px solid ${theme.palette.text.secondary}`,
                        borderBottom: 0,
                        '&:not(:first-of-type)': {
                            borderTopColor: theme.palette.divider,
                        },
                        '&:first-of-type': {
                            borderRadius: `${RADIUS} ${RADIUS} 0 0`,
                        },
                    },
                    [theme.breakpoints.up('lg')]: {
                        mx: '1rem',
                        gap: '1rem',
                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                        '& > li, & > li:first-of-type, & > li:not(:first-of-type)':
                            {
                                padding: '0.875rem 1.25rem 0.75rem',
                                borderRadius: `${RADIUS} ${RADIUS} 0 0`,
                                borderTopColor: theme.palette.text.secondary,
                            },
                    },
                })}
            >
                {sets.map((item) => (
                    <li key={item.studysetUUID}>
                        <SetCardContent
                            item={item}
                            previews={PREVIEWS}
                            previewLines={isPhone ? 1 : 2}
                            canSave={canSave}
                        />
                    </li>
                ))}
            </Box>
            <PastaShelf />
        </Box>
    );
};

export default TrophyCase;
