import { useId, useState } from 'react';
import { Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import PastaShape from 'shared/components/PastaShape/PastaShape';
import { STUDY_MODES } from 'shared/constants';
import { studyPath } from 'shared/utilities/studyCardFilter';
import { useCanSignUp } from 'state/api/authProvidersAPI';
import { ownerSessionExpired } from 'state/local/owner';
import { STUDY_MODE_TILES } from 'views/ViewStudySet/StudyModesGrid/studyModeTiles';
import {
    StudyModeGrid,
    StudyModePaper,
    StudyModesSection,
    StudyModeTitle,
} from 'views/ViewStudySet/styles';

// Review needs saved progress, so it needs an account.
const GUEST_MODES = Object.values(STUDY_MODES).filter(
    (mode) => mode !== STUDY_MODES.REVIEW
);

/** The study modes a logged-out visitor can use on a public set. */
const GuestStudyModes = ({ studysetUUID }: { studysetUUID: string }) => {
    const { t } = useTranslation(['common', 'study']);
    const canSignUp = useCanSignUp();
    const titleId = useId();
    // Their session ran out: studying asks them to log in again first.
    const [expired] = useState(ownerSessionExpired);

    return (
        <StudyModesSection
            aria-labelledby={titleId}
            sx={{ mb: 3, pl: { md: 0 } }}
        >
            <Typography
                id={titleId}
                variant="h6"
                component="h2"
                sx={{ fontWeight: 700, mb: 1.5 }}
            >
                {t('publicView.studyTitle')}
            </Typography>
            <StudyModeGrid
                sx={{
                    // Four tiles: two rows of two, not three and one.
                    '@container (min-width: 42rem)': {
                        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    },
                }}
            >
                {GUEST_MODES.map((mode) => {
                    const { key, shape } = STUDY_MODE_TILES[mode];
                    return (
                        <StudyModePaper
                            key={mode}
                            component={RouterLink}
                            to={studyPath(studysetUUID, mode)}
                            elevation={0}
                            sx={{ textDecoration: 'none' }}
                        >
                            <PastaShape name={shape} size="2.75rem" />
                            <StudyModeTitle
                                component="span"
                                variant="subtitle1"
                            >
                                {t(`study:modes.${key}.title`)}
                            </StudyModeTitle>
                        </StudyModePaper>
                    );
                })}
            </StudyModeGrid>
            {!expired && (
                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: 1.5 }}
                >
                    {t('publicView.studyHint')}{' '}
                    {canSignUp && (
                        <Link
                            component={RouterLink}
                            to="/signUp"
                            state={{ from: `/view/${studysetUUID}` }}
                        >
                            {t('publicView.ctaButton')}
                        </Link>
                    )}
                </Typography>
            )}
        </StudyModesSection>
    );
};

export default GuestStudyModes;
