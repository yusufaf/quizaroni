import { useState } from 'react';
import {
    Box,
    Button,
    Chip,
    Container,
    Divider,
    Paper,
    Skeleton,
    Stack,
    Typography,
} from '@mui/material/';
import { School as SchoolIcon } from '@mui/icons-material/';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useGetPublicStudyset } from 'state/api/studysetsAPI';
import SetCredit from 'components/SetCredit/SetCredit';
import useBrowserTitle from 'hooks/useBrowserTitle';
import CardMedia from 'components/CardMedia/CardMedia';
import CreatedBy from 'shared/components/AuthorLink/CreatedBy';
import AccountLinks from 'shared/components/AccountLinks/AccountLinks';
import { publicCardFiles } from 'shared/utilities/publicStudyset';
import ReportSetButton from 'shared/components/ReportSetButton/ReportSetButton';
import SavePublicSetButton from 'shared/components/SavePublicSetButton/SavePublicSetButton';
import { cardTextProps } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';
import GuestStudyModes from './GuestStudyModes';
import SaveAndStudy from './SaveAndStudy';
import CardText from 'components/CardText/CardText';

type Props = {
    /** False for someone signed in, who can save the set instead. */
    showSignupCta?: boolean;
};

/**
 * Read-only, unauthenticated view of a publicly-shared study set. This is what
 * logged-out visitors (and social/link recipients) land on at `/view/:id`, and
 * study from without an account. It only reads the public endpoint — no user
 * or sync hooks — and fires no authorized request unless a signed-in user
 * saves or reports. Owners viewing
 * while logged in continue to get the full `ViewStudySet` experience (routed
 * in AppRoutes). `ViewStudySet` also falls back to this view, with the sign-up
 * CTA hidden, when a logged-in user opens a set that isn't in their library.
 */
const PublicStudySet = ({ showSignupCta = true }: Props) => {
    const { t } = useTranslation(['common', 'explore']);
    const { id: studysetUUID = '' } = useParams();

    // Set by Save, so that Save and study doesn't make a second copy.
    const [copyUUID, setCopyUUID] = useState<string>();
    const { data, isLoading } = useGetPublicStudyset(studysetUUID);
    const studyset = data?.studyset;

    useBrowserTitle(studyset?.title ?? 'Quizaroni');
    const displayTitle = studyset?.title?.trim() || t('explore:tile.untitled');

    if (isLoading) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Skeleton variant="text" width="60%" height={48} />
                <Skeleton variant="text" width="30%" />
                <Skeleton variant="rectangular" height={120} sx={{ mt: 2 }} />
                <Skeleton variant="rectangular" height={120} sx={{ mt: 2 }} />
            </Container>
        );
    }

    // A failed refetch keeps the set that's already on screen.
    if (!studyset) {
        return (
            <Container maxWidth="sm" sx={{ py: 8, textAlign: 'center' }}>
                <Typography variant="h5" component="h1" gutterBottom>
                    {t('publicView.unavailableTitle')}
                </Typography>
                <Typography color="text.secondary" sx={{ mb: 3 }}>
                    {t('publicView.unavailableBody')}
                </Typography>
                <Button variant="contained" component={RouterLink} to="/">
                    {t('publicView.goHome')}
                </Button>
            </Container>
        );
    }

    const cards = studyset.cards ?? [];
    const fileLabels = {
        term: t('publicView.termImage'),
        definition: t('publicView.definitionImage'),
    };

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Paper elevation={3} sx={{ p: { xs: 2, sm: 4 }, mb: 3 }}>
                <Typography variant="h4" component="h1" fontWeight={700}>
                    {displayTitle}
                </Typography>
                {studyset.username && (
                    <Typography
                        variant="subtitle1"
                        component="p"
                        color="text.secondary"
                        sx={{ mt: 0.5 }}
                    >
                        <CreatedBy
                            username={studyset.username}
                            hasProfile={studyset.authorProfile !== undefined}
                            text={(username) =>
                                t('publicView.createdBy', { username })
                            }
                        />
                    </Typography>
                )}
                {studyset.description && (
                    <Typography variant="body1" sx={{ mt: 2 }}>
                        {studyset.description}
                    </Typography>
                )}
                <SetCredit credits={studyset.credits} sx={{ mt: 2 }} />
                <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    flexWrap="wrap"
                    sx={{ mt: 2, alignItems: 'center' }}
                >
                    <Chip
                        label={t('publicView.cards', { count: cards.length })}
                        color="primary"
                        variant="outlined"
                    />
                    <Stack direction="row" spacing={1} sx={{ ml: 'auto' }}>
                        <SavePublicSetButton
                            studysetUUID={studysetUUID}
                            title={displayTitle}
                            variant="text"
                            onSaved={setCopyUUID}
                        />
                        <ReportSetButton
                            studysetUUID={studysetUUID}
                            title={displayTitle}
                            variant="text"
                        />
                    </Stack>
                </Stack>
            </Paper>

            {!showSignupCta && cards.length > 0 && (
                <SaveAndStudy studysetUUID={studysetUUID} copyUUID={copyUUID} />
            )}
            {showSignupCta && cards.length > 0 && (
                <GuestStudyModes studysetUUID={studysetUUID} />
            )}

            <Stack spacing={2}>
                {cards.map((card, index) => (
                    <Paper
                        key={index}
                        variant="outlined"
                        sx={{ p: { xs: 2, sm: 3 } }}
                    >
                        <Typography variant="overline" color="text.secondary">
                            {t('publicView.term')}
                        </Typography>
                        <Typography
                            variant="h6"
                            component="h2"
                            {...cardTextProps(studyset.languages, 'term')}
                            sx={{ mb: 1.5, ...cardTextSx }}
                        >
                            <CardText text={card.term} />
                        </Typography>
                        <CardMedia
                            files={publicCardFiles(
                                card.files,
                                'term',
                                fileLabels
                            )}
                            side="term"
                            maxHeight="7rem"
                        />
                        <Divider sx={{ mb: 1.5 }} />
                        <Typography variant="overline" color="text.secondary">
                            {t('publicView.definition')}
                        </Typography>
                        <Typography
                            variant="body1"
                            {...cardTextProps(studyset.languages, 'definition')}
                            sx={cardTextSx}
                        >
                            <CardText text={card.definition} />
                        </Typography>
                        <CardMedia
                            files={publicCardFiles(
                                card.files,
                                'definition',
                                fileLabels
                            )}
                            side="definition"
                            maxHeight="7rem"
                        />
                    </Paper>
                ))}
            </Stack>

            {/* Conversion CTA — turns a shared link into a signup. */}
            {showSignupCta && (
                <Paper
                    elevation={0}
                    sx={{
                        mt: 4,
                        p: { xs: 3, sm: 4 },
                        textAlign: 'center',
                        bgcolor: 'action.hover',
                        borderRadius: 2,
                    }}
                >
                    <SchoolIcon color="primary" sx={{ fontSize: 40, mb: 1 }} />
                    <Typography variant="h6" component="h2" fontWeight={700}>
                        {t('publicView.ctaTitle')}
                    </Typography>
                    <Typography
                        sx={{ mt: 1, mb: 2, maxWidth: 480, mx: 'auto' }}
                    >
                        {t('publicView.ctaSubtitle')}
                    </Typography>
                    <AccountLinks from={`/view/${studysetUUID}`} />
                </Paper>
            )}

            <Box sx={{ height: 32 }} />
        </Container>
    );
};

export default PublicStudySet;
