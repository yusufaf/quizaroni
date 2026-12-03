import { useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    IconButton,
    Link,
    List,
    ListItem,
    Stack,
    Typography,
} from '@mui/material';
import {
    Add as AddIcon,
    RemoveCircleOutline as RemoveIcon,
    Star as StarIcon,
} from '@mui/icons-material';
import type { ClassRole } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { toast } from 'react-toastify';
import { LoadingIndicator } from 'shared/components';
import { useClassSets, useRemoveClassSet } from 'state/api/classesAPI';
import { useClassSetOverlays } from 'state/local/hooks/useClassStudyset';
import AddClassSetsDialog from './AddClassSetsDialog';

type Props = {
    classId: string;
    viewerRole: ClassRole;
};

// The sets a class shares. Students' favorites and labels come from their
// own overlay on this device.
const ClassSets = ({ classId, viewerRole }: Props) => {
    const canManage = viewerRole !== 'student';
    const { t } = useTranslation();
    const sets = useClassSets(classId);
    const overlays = useClassSetOverlays();
    const remove = useRemoveClassSet(classId);
    const [adding, setAdding] = useState(false);

    const overlayById = useMemo(
        () => new Map((overlays.data ?? []).map((o) => [o.studysetUUID, o])),
        [overlays.data]
    );
    const ordered = useMemo(() => {
        const list = sets.data ?? [];
        const fav = (id: string) => overlayById.get(id)?.favorited === true;
        return [
            ...list.filter((s) => fav(s.studysetUUID)),
            ...list.filter((s) => !fav(s.studysetUUID)),
        ];
    }, [sets.data, overlayById]);
    const existing = useMemo(
        () => new Set((sets.data ?? []).map((s) => s.studysetUUID)),
        [sets.data]
    );

    if (sets.isPending) return <LoadingIndicator />;
    if (sets.isError) {
        return (
            <Alert severity="error" role="alert">
                {t('classes.sets.loadFailed')}
            </Alert>
        );
    }

    const handleRemove = (studysetUUID: string) =>
        remove.mutate(studysetUUID, {
            onError: () => toast.error(t('classes.sets.removeFailed')),
        });

    return (
        <Stack spacing={2}>
            {canManage && (
                <Box>
                    <Button
                        variant="contained"
                        startIcon={<AddIcon />}
                        onClick={() => setAdding(true)}
                    >
                        {t('classes.sets.add')}
                    </Button>
                </Box>
            )}
            {ordered.length === 0 ? (
                <Typography color="text.secondary">
                    {t('classes.sets.empty')}
                </Typography>
            ) : (
                <List>
                    {ordered.map((set) => {
                        const overlay = overlayById.get(set.studysetUUID);
                        return (
                            <ListItem
                                key={set.studysetUUID}
                                disableGutters
                                secondaryAction={
                                    (viewerRole === 'owner' ||
                                        set.ownedByViewer) && (
                                        <IconButton
                                            edge="end"
                                            aria-label={t(
                                                'classes.sets.remove',
                                                { title: set.title }
                                            )}
                                            onClick={() =>
                                                handleRemove(set.studysetUUID)
                                            }
                                            disabled={remove.isPending}
                                        >
                                            <RemoveIcon />
                                        </IconButton>
                                    )
                                }
                            >
                                <Stack spacing={0.5}>
                                    <Stack
                                        direction="row"
                                        spacing={1}
                                        alignItems="center"
                                    >
                                        {overlay?.favorited && (
                                            <StarIcon
                                                color="warning"
                                                fontSize="small"
                                                titleAccess={t(
                                                    'classes.sets.favorite'
                                                )}
                                            />
                                        )}
                                        <Link
                                            component={RouterLink}
                                            to={`/view/${set.studysetUUID}`}
                                            state={{ classId }}
                                            underline="hover"
                                            fontWeight={600}
                                        >
                                            {set.title}
                                        </Link>
                                    </Stack>
                                    <Typography
                                        variant="body2"
                                        color="text.secondary"
                                    >
                                        {[
                                            t('classes.sets.termCount', {
                                                count: set.termCount,
                                            }),
                                            set.username &&
                                                t('classes.sets.by', {
                                                    username: set.username,
                                                }),
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </Typography>
                                    {(overlay?.labels.length ?? 0) > 0 && (
                                        <Stack
                                            direction="row"
                                            spacing={0.5}
                                            useFlexGap
                                            flexWrap="wrap"
                                        >
                                            {overlay!.labels.map((label) => (
                                                <Chip
                                                    key={label}
                                                    label={label}
                                                    size="small"
                                                />
                                            ))}
                                        </Stack>
                                    )}
                                </Stack>
                            </ListItem>
                        );
                    })}
                </List>
            )}
            {canManage && (
                <AddClassSetsDialog
                    open={adding}
                    onClose={() => setAdding(false)}
                    classId={classId}
                    existing={existing}
                />
            )}
        </Stack>
    );
};

export default ClassSets;
