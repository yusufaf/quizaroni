import { FormEvent, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Container,
    List,
    ListItem,
    ListItemButton,
    ListItemText,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import { Add } from '@mui/icons-material';
import { normalizeJoinCode } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { LoadingIndicator } from 'shared/components';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { type ClassSummary, useClasses } from 'state/api/classesAPI';
import { useIsTeacher, useTeacherStatus } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';
import CreateClassDialog from './CreateClassDialog';
import TeacherHint from './TeacherHint';

const ClassList = ({
    title,
    id,
    classes,
}: {
    title: string;
    id: string;
    classes: ClassSummary[];
}) => {
    const { t } = useTranslation();
    if (classes.length === 0) return null;
    return (
        <Box component="section" aria-labelledby={id}>
            <Typography variant="h5" component="h2" id={id}>
                {title}
            </Typography>
            <List>
                {classes.map((c) => (
                    <ListItem key={c.id} disablePadding>
                        <ListItemButton
                            component={RouterLink}
                            to={`/classes/${c.id}`}
                        >
                            <ListItemText
                                primary={c.name}
                                secondary={t('classes.memberCount', {
                                    count: c.memberCount,
                                })}
                            />
                        </ListItemButton>
                    </ListItem>
                ))}
            </List>
        </Box>
    );
};

const JoinForm = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [value, setValue] = useState('');
    const [invalid, setInvalid] = useState(false);

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        const code = normalizeJoinCode(value);
        if (code === null) {
            setInvalid(true);
            return;
        }
        navigate(`/join/${code}`);
    };

    return (
        <Box
            component="form"
            onSubmit={handleSubmit}
            aria-labelledby="classes-join"
            noValidate
        >
            <Typography variant="h5" component="h2" id="classes-join">
                {t('classes.joinForm.title')}
            </Typography>
            <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{ mt: 1 }}
                alignItems={{ sm: 'flex-start' }}
            >
                <TextField
                    label={t('classes.joinForm.codeLabel')}
                    value={value}
                    onChange={(e) => {
                        setValue(e.target.value);
                        setInvalid(false);
                    }}
                    error={invalid}
                    helperText={
                        invalid
                            ? t('classes.joinForm.invalid')
                            : t('classes.joinForm.hint')
                    }
                    size="small"
                    inputProps={{ autoCapitalize: 'characters' }}
                />
                <Button type="submit" variant="outlined">
                    {t('classes.joinForm.submit')}
                </Button>
            </Stack>
        </Box>
    );
};

// Classrooms, still behind the instance's QZ_CLASSES flag.
const Classes = () => {
    const { t } = useTranslation();
    const status = useTeacherStatus();
    const isTeacher = useIsTeacher();
    const classes = useClasses();
    const [creating, setCreating] = useState(false);
    useBrowserTitle(t('pageTitles.classes'));

    if (status.isPending) return <LoadingIndicator />;
    if (status.isError) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="error" role="alert">
                    {t('classes.loadFailed')}
                </Alert>
            </Container>
        );
    }
    if (!status.data.enabled) return <NotFound />;

    const taught = (classes.data ?? []).filter((c) => c.role !== 'student');
    const enrolled = (classes.data ?? []).filter((c) => c.role === 'student');

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Stack spacing={4}>
                <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                    flexWrap="wrap"
                    gap={2}
                >
                    <Typography variant="h4" component="h1">
                        {t('classes.title')}
                    </Typography>
                    {isTeacher && (
                        <Button
                            variant="contained"
                            startIcon={<Add />}
                            onClick={() => setCreating(true)}
                        >
                            {t('classes.create.open')}
                        </Button>
                    )}
                </Stack>
                <Stack spacing={2}>
                    <JoinForm />
                    <TeacherHint />
                </Stack>
                {classes.isPending && <LoadingIndicator />}
                {classes.isError && (
                    <Alert severity="error" role="alert">
                        {t('classes.loadFailed')}
                    </Alert>
                )}
                {classes.data?.length === 0 && (
                    <Typography>{t('classes.empty')}</Typography>
                )}
                <ClassList
                    title={t('classes.teaching')}
                    id="classes-teaching"
                    classes={taught}
                />
                <ClassList
                    title={t('classes.enrolled')}
                    id="classes-enrolled"
                    classes={enrolled}
                />
            </Stack>
            {creating && (
                <CreateClassDialog open onClose={() => setCreating(false)} />
            )}
        </Container>
    );
};

export default Classes;
