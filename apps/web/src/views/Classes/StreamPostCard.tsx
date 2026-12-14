import { Box, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import {
    type StreamComment,
    type StreamPost,
    useCreateStreamComment,
    useSetStreamPin,
} from 'state/api/classStreamAPI';
import StreamTextForm from './StreamTextForm';

type Props = {
    classId: string;
    post: StreamPost;
    canComment: boolean;
    canModerate: boolean;
};

const Byline = ({ item, id }: { item: StreamComment; id?: string }) => {
    const { t } = useTranslation();
    const teacher =
        item.authorRole === 'owner' || item.authorRole === 'co_teacher';
    return (
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography id={id} variant="subtitle2" component="span">
                {item.authorName}
            </Typography>
            {teacher && item.authorRole && (
                <Chip
                    size="small"
                    label={t(`classes.roles.${item.authorRole}`)}
                />
            )}
            <Typography
                variant="caption"
                color="text.secondary"
                component="time"
                dateTime={item.createdAt}
            >
                {new Date(item.createdAt).toLocaleString()}
            </Typography>
        </Stack>
    );
};

const StreamPostCard = ({ classId, post, canComment, canModerate }: Props) => {
    const { t } = useTranslation();
    const comment = useCreateStreamComment(classId);
    const pin = useSetStreamPin(classId);
    const authorId = `stream-post-${post.id}-author`;
    const pinned = post.pinnedAt !== null;

    return (
        <Paper
            component="article"
            aria-labelledby={authorId}
            variant="outlined"
            sx={{ p: 2 }}
        >
            <Stack spacing={1.5}>
                <Stack
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    justifyContent="space-between"
                >
                    <Byline item={post} id={authorId} />
                    {canModerate && post.kind === 'announcement' && (
                        <Button
                            size="small"
                            disabled={pin.isPending}
                            onClick={() =>
                                pin.mutate(
                                    { postId: post.id, pinned: !pinned },
                                    {
                                        onError: () =>
                                            toast.error(
                                                t('classes.stream.pinFailed')
                                            ),
                                    }
                                )
                            }
                        >
                            {pinned
                                ? t('classes.stream.unpin')
                                : t('classes.stream.pin')}
                        </Button>
                    )}
                </Stack>
                {(post.kind === 'announcement' || pinned) && (
                    <Stack direction="row" spacing={1}>
                        {post.kind === 'announcement' && (
                            <Chip
                                size="small"
                                color="primary"
                                variant="outlined"
                                label={t('classes.stream.announcement')}
                            />
                        )}
                        {pinned && (
                            <Chip
                                size="small"
                                label={t('classes.stream.pinned')}
                            />
                        )}
                    </Stack>
                )}
                <Typography
                    sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                >
                    {post.body}
                </Typography>
                {post.comments.length > 0 && (
                    <Box
                        component="ul"
                        aria-label={t('classes.stream.comments')}
                        sx={{
                            listStyle: 'none',
                            m: 0,
                            pl: 2,
                            borderLeft: 2,
                            borderColor: 'divider',
                        }}
                    >
                        {post.comments.map((c) => (
                            <Box component="li" key={c.id} sx={{ py: 0.75 }}>
                                <Byline item={c} />
                                <Typography
                                    variant="body2"
                                    sx={{
                                        whiteSpace: 'pre-wrap',
                                        overflowWrap: 'anywhere',
                                    }}
                                >
                                    {c.body}
                                </Typography>
                            </Box>
                        ))}
                    </Box>
                )}
                {canComment && (
                    <StreamTextForm
                        size="small"
                        label={t('classes.stream.commentLabel')}
                        submitLabel={t('classes.stream.commentSubmit')}
                        failedMessage={t('classes.stream.commentFailed')}
                        onSubmit={(body) =>
                            comment.mutateAsync({ postId: post.id, body })
                        }
                    />
                )}
            </Stack>
        </Paper>
    );
};

export default StreamPostCard;
