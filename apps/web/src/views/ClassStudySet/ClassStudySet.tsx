import { useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Chip,
    Container,
    Divider,
    IconButton,
    Paper,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import {
    ArrowBack,
    ContentCopy,
    DeleteOutline,
    EmojiEventsOutlined,
    NoteAdd,
    Star,
    StarBorder,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import CardMedia from 'components/CardMedia/CardMedia';
import SetCredit from 'components/SetCredit/SetCredit';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import type { Note, Studyset } from 'shared/types';
import { cardTextProps } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';
import { useClass } from 'state/api/classesAPI';
import { useGetUser } from 'state/api/usersAPI';
import {
    useClassSetOverlay,
    useClassSetOverlayActions,
} from 'state/local/hooks/useClassStudyset';
import StudyModesGrid from 'views/ViewStudySet/StudyModesGrid/StudyModesGrid';
import CopyClassSetDialog from './CopyClassSetDialog';

// Only for a set opened from a class: several classes can share one set.
const LeaderboardLink = ({
    classId,
    studysetUUID,
}: {
    classId: string;
    studysetUUID: string;
}) => {
    const { t } = useTranslation();
    const { data: cls } = useClass(classId);
    if (!cls?.leaderboard?.enabled) return null;
    const params = new URLSearchParams({
        tab: 'leaderboard',
        set: studysetUUID,
    });
    return (
        <Button
            component={RouterLink}
            to={`/classes/${encodeURIComponent(classId)}?${params}`}
            startIcon={<EmojiEventsOutlined />}
        >
            {t('classes.leaderboard.tab')}
        </Button>
    );
};

type Actions = ReturnType<typeof useClassSetOverlayActions>;

const CardNotes = ({
    cardUUID,
    notes,
    actions,
}: {
    cardUUID: string;
    notes: Note[];
    actions: Actions;
}) => {
    const { t } = useTranslation();
    return (
        <Stack spacing={1} sx={{ mt: 1.5 }}>
            <Typography variant="overline" color="text.secondary">
                {t('classSet.myNotes')}
            </Typography>
            {notes.map((note) => (
                <Stack
                    key={note.noteUUID}
                    direction="row"
                    spacing={1}
                    alignItems="flex-start"
                >
                    <TextField
                        defaultValue={note.text}
                        label={t('classSet.noteLabel')}
                        size="small"
                        multiline
                        fullWidth
                        onBlur={(e) => {
                            if (e.target.value !== note.text) {
                                void actions.editNote(
                                    cardUUID,
                                    note.noteUUID,
                                    e.target.value
                                );
                            }
                        }}
                    />
                    <IconButton
                        aria-label={t('classSet.deleteNote')}
                        onClick={() =>
                            void actions.deleteNote(cardUUID, note.noteUUID)
                        }
                    >
                        <DeleteOutline />
                    </IconButton>
                </Stack>
            ))}
            <Box>
                <Button
                    size="small"
                    startIcon={<NoteAdd />}
                    onClick={() => void actions.addNote(cardUUID)}
                >
                    {t('classSet.addNote')}
                </Button>
            </Box>
        </Stack>
    );
};

type Props = { studyset: Studyset };

// A class set, read-only. A student's favorite, labels and notes go to their
// overlay on this device; nothing here writes to the teacher's set.
const ClassStudySet = ({ studyset }: Props) => {
    const { t } = useTranslation();
    const location = useLocation();
    const classId = (location.state as { classId?: string } | null)?.classId;
    const navigate = useNavigate();
    const { data: userData = DEFAULT_USER_RESPONSE } = useGetUser();
    const overlay = useClassSetOverlay(studyset.studysetUUID);
    const actions = useClassSetOverlayActions(studyset.studysetUUID);
    const [copying, setCopying] = useState(false);
    useBrowserTitle(studyset.title);

    const favorited = overlay.data?.favorited ?? false;
    const myLabels = overlay.data?.labels ?? [];
    const labelOptions = [
        ...new Set([...(userData.user?.labels ?? []), ...myLabels]),
    ];
    const cards = studyset.cards ?? [];

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Button
                startIcon={<ArrowBack />}
                onClick={() => navigate(-1)}
                sx={{ mb: 2 }}
            >
                {t('classSet.back')}
            </Button>
            <Paper elevation={3} sx={{ p: { xs: 2, sm: 4 }, mb: 3 }}>
                <Stack direction="row" alignItems="flex-start" spacing={1}>
                    <Typography
                        variant="h4"
                        component="h1"
                        fontWeight={700}
                        sx={{ flex: 1 }}
                    >
                        {studyset.title?.trim() || t('home.untitledSet')}
                    </Typography>
                    <Tooltip
                        title={
                            favorited
                                ? t('classSet.unfavorite')
                                : t('classSet.favorite')
                        }
                    >
                        <IconButton
                            aria-label={t('classSet.favorite')}
                            aria-pressed={favorited}
                            onClick={() =>
                                void actions.setFavorited(!favorited)
                            }
                        >
                            {favorited ? (
                                <Star color="warning" />
                            ) : (
                                <StarBorder />
                            )}
                        </IconButton>
                    </Tooltip>
                </Stack>
                {studyset.username && (
                    <Typography
                        variant="subtitle1"
                        component="p"
                        color="text.secondary"
                        sx={{ mt: 0.5 }}
                    >
                        {t('publicView.createdBy', {
                            username: studyset.username,
                        })}
                    </Typography>
                )}
                {studyset.description && (
                    <Typography variant="body1" sx={{ mt: 2 }}>
                        {studyset.description}
                    </Typography>
                )}
                <SetCredit credits={studyset.credits} sx={{ mt: 2 }} />
                <Alert severity="info" sx={{ mt: 2 }}>
                    {t('classSet.readOnly')}
                </Alert>
                <Autocomplete
                    multiple
                    freeSolo
                    options={labelOptions}
                    value={myLabels}
                    onChange={(_, value) =>
                        void actions.setLabels(
                            value.map((v) => v.trim()).filter(Boolean)
                        )
                    }
                    renderTags={(value, getTagProps) =>
                        value.map((label, index) => (
                            <Chip
                                label={label}
                                size="small"
                                {...getTagProps({ index })}
                                key={label}
                            />
                        ))
                    }
                    renderInput={(params) => (
                        <TextField
                            {...params}
                            label={t('classSet.labels')}
                            size="small"
                        />
                    )}
                    sx={{ mt: 2 }}
                />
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
                    {classId && (
                        <LeaderboardLink
                            classId={classId}
                            studysetUUID={studyset.studysetUUID}
                        />
                    )}
                    <Button
                        startIcon={<ContentCopy />}
                        onClick={() => setCopying(true)}
                        sx={{ ml: 'auto' }}
                    >
                        {t('classSet.saveCopy')}
                    </Button>
                </Stack>
            </Paper>

            <Box sx={{ mb: 3 }}>
                <StudyModesGrid
                    studysetUUID={studyset.studysetUUID}
                    cards={cards}
                />
            </Box>

            <Stack spacing={2}>
                {cards.map((card) => (
                    <Paper
                        key={card.cardUUID}
                        variant="outlined"
                        sx={{ p: { xs: 2, sm: 3 } }}
                    >
                        <Typography variant="overline" color="text.secondary">
                            {t('publicView.term')}
                        </Typography>
                        <Typography
                            variant="h6"
                            component="h2"
                            {...cardTextProps(studyset.metadata, 'term')}
                            sx={{ mb: 1.5, ...cardTextSx }}
                        >
                            {card.term}
                        </Typography>
                        <CardMedia
                            files={card.files}
                            side="term"
                            maxHeight="7rem"
                        />
                        <Divider sx={{ mb: 1.5 }} />
                        <Typography variant="overline" color="text.secondary">
                            {t('publicView.definition')}
                        </Typography>
                        <Typography
                            variant="body1"
                            {...cardTextProps(studyset.metadata, 'definition')}
                            sx={cardTextSx}
                        >
                            {card.definition}
                        </Typography>
                        <CardMedia
                            files={card.files}
                            side="definition"
                            maxHeight="7rem"
                        />
                        <CardNotes
                            cardUUID={card.cardUUID}
                            notes={overlay.data?.notes[card.cardUUID] ?? []}
                            actions={actions}
                        />
                    </Paper>
                ))}
            </Stack>

            <CopyClassSetDialog
                open={copying}
                onClose={() => setCopying(false)}
                studysetUUID={studyset.studysetUUID}
            />
        </Container>
    );
};

export default ClassStudySet;
