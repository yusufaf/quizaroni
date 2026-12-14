import { useCallback, useState } from 'react';
import {
    Alert,
    Button,
    MenuItem,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { LoadingIndicator } from 'shared/components';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';
import { isHttpStatus } from 'state/api/apiClient';
import {
    type StreamPolicy,
    type StreamPostEvent,
    useClassStream,
    useClassStreamLive,
    useCreateStreamPost,
    useSetStreamPolicy,
} from 'state/api/classStreamAPI';
import StreamPostCard from './StreamPostCard';
import StreamTextForm from './StreamTextForm';

const POLICIES: StreamPolicy[] = ['all', 'comment_only', 'teacher_only'];

// The class stream (#281), behind the instance's QZ_STREAM flag.
const ClassStream = ({ classId }: { classId: string }) => {
    const { t } = useTranslation();
    const stream = useClassStream(classId);
    const createPost = useCreateStreamPost(classId);
    const setPolicy = useSetStreamPolicy(classId);
    const [announcement, setAnnouncement] = useState('');

    // Only the live region speaks: focus stays wherever the user is.
    const announce = useCallback(
        (events: StreamPostEvent[]) => {
            const [only] = events;
            const message =
                events.length === 1 && only
                    ? t(`classes.stream.live.${only.kind}`, {
                          name: only.authorName,
                      })
                    : t('classes.stream.live.many', { count: events.length });
            // A changed string, so the same message is read out again.
            setAnnouncement((prev) =>
                prev === message ? `${message} ` : message
            );
        },
        [t]
    );

    const first = stream.data?.pages[0];
    // Only a cursor from a fetch made after mount: a cached one would
    // replay history as if it were new.
    useClassStreamLive(
        classId,
        stream.isFetchedAfterMount ? first?.cursor : undefined,
        announce
    );

    const liveRegion = (
        <VisuallyHidden role="status" aria-live="polite">
            {announcement}
        </VisuallyHidden>
    );

    if (stream.isPending) {
        return (
            <>
                {liveRegion}
                <LoadingIndicator />
            </>
        );
    }
    // A failed refresh keeps what was loaded on screen, unless the user
    // has lost access to the class or the stream.
    const lostAccess =
        stream.isRefetchError &&
        [401, 403, 404].some((status) => isHttpStatus(stream.error, status));
    if (!first || lostAccess) {
        return (
            <>
                {liveRegion}
                <Alert severity="error" role="alert">
                    {t('classes.stream.loadFailed')}
                </Alert>
            </>
        );
    }

    const posts = (stream.data?.pages ?? []).flatMap((page) => page.posts);
    const studentNote =
        first.canModerate || first.canPost
            ? null
            : first.policy === 'comment_only'
              ? t('classes.stream.commentOnlyNote')
              : first.policy === 'teacher_only'
                ? t('classes.stream.teacherOnlyNote')
                : null;

    return (
        <Stack spacing={2}>
            {liveRegion}
            <Typography variant="h2" sx={{ typography: 'h6' }}>
                {t('classes.stream.heading')}
            </Typography>
            {(stream.isRefetchError || stream.isFetchNextPageError) && (
                <Alert severity="warning" role="alert">
                    {t(
                        stream.isRefetchError
                            ? 'classes.stream.refreshFailed'
                            : 'classes.stream.olderFailed'
                    )}
                </Alert>
            )}
            {first.canModerate && (
                <TextField
                    select
                    size="small"
                    label={t('classes.stream.policy.label')}
                    value={first.policy}
                    disabled={setPolicy.isPending}
                    onChange={(e) =>
                        setPolicy.mutate(e.target.value as StreamPolicy, {
                            onError: () =>
                                toast.error(t('classes.stream.policyFailed')),
                        })
                    }
                    sx={{ maxWidth: 360 }}
                >
                    {POLICIES.map((policy) => (
                        <MenuItem key={policy} value={policy}>
                            {t(`classes.stream.policy.${policy}`)}
                        </MenuItem>
                    ))}
                </TextField>
            )}
            {first.canPost && (
                <StreamTextForm
                    label={
                        first.canModerate
                            ? t('classes.stream.announceLabel')
                            : t('classes.stream.postLabel')
                    }
                    submitLabel={t('classes.stream.submit')}
                    failedMessage={t('classes.stream.postFailed')}
                    onSubmit={(body) => createPost.mutateAsync(body)}
                />
            )}
            {studentNote && (
                <Typography color="text.secondary">{studentNote}</Typography>
            )}
            {first.pinned.length > 0 && (
                <Stack
                    component="section"
                    spacing={1.5}
                    aria-label={t('classes.stream.pinnedHeading')}
                >
                    {first.pinned.map((post) => (
                        <StreamPostCard
                            key={post.id}
                            classId={classId}
                            post={post}
                            canComment={first.canComment}
                            canModerate={first.canModerate}
                        />
                    ))}
                </Stack>
            )}
            {posts.length === 0 && first.pinned.length === 0 ? (
                <Typography color="text.secondary">
                    {t('classes.stream.empty')}
                </Typography>
            ) : (
                <Stack spacing={1.5}>
                    {posts.map((post) => (
                        <StreamPostCard
                            key={post.id}
                            classId={classId}
                            post={post}
                            canComment={first.canComment}
                            canModerate={first.canModerate}
                        />
                    ))}
                </Stack>
            )}
            {stream.hasNextPage && (
                <Button
                    onClick={() => void stream.fetchNextPage()}
                    disabled={stream.isFetchingNextPage}
                    sx={{ alignSelf: 'center' }}
                >
                    {t('classes.stream.older')}
                </Button>
            )}
        </Stack>
    );
};

export default ClassStream;
