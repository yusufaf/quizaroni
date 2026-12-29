import { Box, Button, Typography } from '@mui/material';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { STUDY_MODES } from 'shared/constants';
import type { Studyset } from 'shared/types';
import { studyPath } from 'shared/utilities/studyCardFilter';
import { summarizeDue } from 'views/Explore/forYou';

type Props = {
    studysets: Studyset[];
    // Undefined until the first count is done.
    dueCounts: ReadonlyMap<string, number> | undefined;
};

// The cards due across the library, and a way into the set with the most.
const DueReviews = ({ studysets, dueCounts }: Props) => {
    const { t } = useTranslation(['common', 'explore']);
    const summaryId = useId();
    const due = dueCounts && summarizeDue(dueCounts);
    // A set deleted a moment ago can still be in the counts.
    const mostDue =
        due && studysets.find((set) => set.studysetUUID === due.studysetUUID);
    if (!due || !mostDue) return null;

    return (
        <Box
            sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                mb: '1.5rem',
            }}
        >
            <Box id={summaryId} sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600 }}>
                    {t('tile.due.title', {
                        ns: 'explore',
                        count: due.cardCount,
                        sets: t('tile.due.sets', {
                            ns: 'explore',
                            count: due.setCount,
                        }),
                    })}
                </Typography>
                {due.setCount > 1 && (
                    <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ overflowWrap: 'anywhere' }}
                    >
                        {t('home.mostDue', {
                            title: mostDue.title || t('home.untitledSet'),
                        })}
                    </Typography>
                )}
            </Box>
            <Button
                component={Link}
                to={studyPath(mostDue.studysetUUID, STUDY_MODES.REVIEW)}
                variant="contained"
                aria-describedby={summaryId}
            >
                {t('tile.due.review', { ns: 'explore' })}
            </Button>
        </Box>
    );
};

export default DueReviews;
