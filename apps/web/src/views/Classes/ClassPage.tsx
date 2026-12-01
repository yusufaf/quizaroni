import { useState } from 'react';
import {
    Alert,
    Box,
    Container,
    List,
    ListItem,
    ListItemText,
    Stack,
    Tab,
    Tabs,
    Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { LoadingIndicator } from 'shared/components';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { isHttpStatus } from 'state/api/apiClient';
import { useClass, useClassMembers } from 'state/api/classesAPI';
import { useTeacherStatus } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';
import ClassSets from './ClassSets';
import InvitePanel from './InvitePanel';

const People = ({ classId }: { classId: string }) => {
    const { t } = useTranslation();
    const members = useClassMembers(classId, true);
    if (members.isPending) return <LoadingIndicator />;
    if (members.isError) {
        return (
            <Alert severity="error" role="alert">
                {t('classes.people.loadFailed')}
            </Alert>
        );
    }
    return (
        <Stack spacing={1}>
            <Typography>
                {t('classes.peopleCount', { count: members.data.length })}
            </Typography>
            <List>
                {members.data.map((m) => (
                    <ListItem key={m.userId} disableGutters>
                        {/* The server sends emails only to the class's
                            teachers; show whatever it sent. */}
                        <ListItemText
                            primary={m.name}
                            secondary={
                                m.email
                                    ? `${t(`classes.roles.${m.role}`)} · ${m.email}`
                                    : t(`classes.roles.${m.role}`)
                            }
                        />
                    </ListItem>
                ))}
            </List>
        </Stack>
    );
};

// Classrooms, still behind the instance's QZ_CLASSES flag.
const ClassPage = () => {
    const { t } = useTranslation();
    const { classId = '' } = useParams();
    const status = useTeacherStatus();
    const detail = useClass(classId);
    const [tab, setTab] = useState(0);
    useBrowserTitle(detail.data?.name ?? t('pageTitles.class'));

    if (status.isPending || (status.data?.enabled && detail.isPending)) {
        return <LoadingIndicator />;
    }
    if (status.isError) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="error" role="alert">
                    {t('classes.loadFailed')}
                </Alert>
            </Container>
        );
    }
    if (!status.data.enabled || isHttpStatus(detail.error, 404)) {
        return <NotFound />;
    }
    if (detail.isError) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="error" role="alert">
                    {t('classes.loadFailed')}
                </Alert>
            </Container>
        );
    }
    const cls = detail.data;
    if (!cls) return <LoadingIndicator />;

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Stack spacing={3}>
                <Typography variant="h4" component="h1">
                    {cls.name}
                </Typography>
                {cls.joinCode !== null && (
                    <InvitePanel name={cls.name} code={cls.joinCode} />
                )}
                <Box>
                    <Tabs
                        value={tab}
                        onChange={(_, value: number) => setTab(value)}
                        aria-label={t('classes.tabsLabel')}
                    >
                        <Tab
                            label={t('classes.sets.tab')}
                            id="class-tab-sets"
                            aria-controls="class-tabpanel-sets"
                        />
                        <Tab
                            label={t('classes.people.tab')}
                            id="class-tab-people"
                            aria-controls="class-tabpanel-people"
                        />
                    </Tabs>
                    <Box
                        role="tabpanel"
                        id="class-tabpanel-sets"
                        aria-labelledby="class-tab-sets"
                        hidden={tab !== 0}
                        sx={{ pt: 2 }}
                    >
                        {tab === 0 && (
                            <ClassSets
                                classId={cls.id}
                                canManage={cls.role !== 'student'}
                            />
                        )}
                    </Box>
                    <Box
                        role="tabpanel"
                        id="class-tabpanel-people"
                        aria-labelledby="class-tab-people"
                        hidden={tab !== 1}
                        sx={{ pt: 2 }}
                    >
                        {tab === 1 && <People classId={cls.id} />}
                    </Box>
                </Box>
            </Stack>
        </Container>
    );
};

export default ClassPage;
