import { BrokenImage } from '@mui/icons-material';
import {
    Box,
    Button,
    ButtonBase,
    CircularProgress,
    Dialog,
    DialogContent,
    Link,
    Skeleton,
    TextField,
    Typography,
    useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useQueryClient } from '@tanstack/react-query';
import { NewTabHint } from 'components/DocsLink/DocsLink';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import type { CardFileMetadata, UUID } from 'shared/types';
import { randomUUID } from 'shared/utilities/uuid';
import { HttpError } from 'state/api/apiClient';
import { importImage, useImageSearch } from 'state/api/imagesAPI';

const MAX_SEARCH_LENGTH = 200;

type Props = {
    association: 'term' | 'definition';
    cardUUID: UUID;
    initialSearch: string;
    onClose: () => void;
    /** After the closing animation, when focus can move. */
    onExited: () => void;
    onImageAdded: (file: CardFileMetadata, attached: boolean) => void;
    open: boolean;
    studysetUUID: UUID;
};

type Problem = 'offline' | 'busy' | 'failed';
const problemOf = (error: unknown): Problem => {
    if (!navigator.onLine) return 'offline';
    return error instanceof HttpError && [429, 503, 504].includes(error.status)
        ? 'busy'
        : 'failed';
};

// Wikimedia can take seconds to draw a preview nobody asked for before.
const Preview = ({ src }: { src: string }) => {
    const [state, setState] = useState<'loading' | 'loaded' | 'failed'>(
        'loading'
    );
    return (
        <Box
            sx={{
                position: 'relative',
                height: '8rem',
                // Many diagrams are transparent.
                backgroundColor: 'white',
            }}
        >
            {state === 'loading' && (
                <Skeleton
                    variant="rectangular"
                    sx={{
                        position: 'absolute',
                        inset: 0,
                        height: '100%',
                        backgroundColor: 'grey.300',
                    }}
                />
            )}
            {state === 'failed' ? (
                <Box
                    sx={{
                        height: '100%',
                        display: 'grid',
                        placeItems: 'center',
                        color: 'grey.700',
                    }}
                >
                    <BrokenImage />
                </Box>
            ) : (
                <Box
                    component="img"
                    src={src}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onLoad={() => setState('loaded')}
                    onError={() => setState('failed')}
                    sx={{
                        display: 'block',
                        width: '100%',
                        height: '100%',
                        objectFit: 'contain',
                    }}
                />
            )}
        </Box>
    );
};

const ImageSearchDialog = ({
    association,
    cardUUID,
    initialSearch,
    onClose,
    onExited,
    onImageAdded,
    open,
    studysetUUID,
}: Props) => {
    const { t } = useTranslation();
    const queryClient = useQueryClient();
    const fullScreen = useMediaQuery(useTheme().breakpoints.down('sm'));

    const [text, setText] = useState(initialSearch.slice(0, MAX_SEARCH_LENGTH));
    const [search, setSearch] = useState('');
    const results = useImageSearch(search);
    const images = useMemo(() => {
        const all = results.data?.pages.flatMap((page) => page.images) ?? [];
        return [...new Map(all.map((image) => [image.pageId, image])).values()];
    }, [results.data]);

    const [addingId, setAddingId] = useState<number>();
    const [addProblem, setAddProblem] = useState<Problem>();
    const importIds = useRef(new Map<number, UUID>());
    const isOpen = useRef(open);
    isOpen.current = open;

    // Load more puts focus on the first image it added.
    const listRef = useRef<HTMLUListElement>(null);
    const focusFrom = useRef<number>();
    useEffect(() => {
        const from = focusFrom.current;
        if (from === undefined || images.length <= from) return;
        focusFrom.current = undefined;
        listRef.current?.children[from]?.querySelector('button')?.focus();
    }, [images.length]);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        // React passes this on to a form around the card editor, too.
        event.stopPropagation();
        const next = text.trim();
        if (!next || results.isFetching) return;
        setAddProblem(undefined);
        focusFrom.current = undefined;
        if (next !== search) setSearch(next);
        else if (results.isError) void results.refetch();
    };

    const loadMore = () => {
        if (results.isFetching) return;
        focusFrom.current = images.length;
        void results.fetchNextPage();
    };

    const add = async (pageId: number) => {
        if (addingId !== undefined) return;
        setAddingId(pageId);
        setAddProblem(undefined);
        const importId = importIds.current.get(pageId) ?? randomUUID();
        importIds.current.set(pageId, importId);
        try {
            const { attached, ...file } = await importImage({
                pageId,
                importId,
                studysetUUID,
                cardUUID,
                association,
            });
            // As after an upload: stale, but don't re-seed the open editor.
            void queryClient.invalidateQueries({
                queryKey: ['studysets'],
                refetchType: 'none',
            });
            onImageAdded({ ...file, association }, attached === true);
            toast.success(t('imageSearch.added'));
            if (isOpen.current) onClose();
        } catch (error) {
            if (isOpen.current) setAddProblem(problemOf(error));
            else toast.error(t('imageSearch.addFailed'));
        } finally {
            setAddingId(undefined);
        }
    };

    const isInvalid =
        results.error instanceof HttpError && results.error.status === 400;
    const searchProblem =
        results.isError && !isInvalid ? problemOf(results.error) : undefined;

    const problemText = (problem: Problem, failed: string) =>
        ({
            offline: t('imageSearch.offline'),
            busy: t('imageSearch.busy'),
            failed,
        })[problem];

    const status = () => {
        if (addingId !== undefined) return t('imageSearch.adding');
        if (addProblem) {
            return problemText(addProblem, t('imageSearch.addFailed'));
        }
        if (results.isFetching) return t('imageSearch.searching');
        if (searchProblem) {
            return problemText(searchProblem, t('imageSearch.searchFailed'));
        }
        if (isInvalid || (results.data && images.length === 0)) {
            return t('imageSearch.noResults');
        }
        return results.data
            ? t('imageSearch.resultCount', { count: images.length })
            : '';
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            aria-label={t('imageSearch.title')}
            fullScreen={fullScreen}
            fullWidth
            maxWidth="md"
            TransitionProps={{ onExited }}
        >
            <StandardDialogTitle
                title={t('imageSearch.title')}
                onClose={onClose}
            />
            <DialogContent>
                <Box
                    component="form"
                    role="search"
                    onSubmit={submit}
                    sx={{ display: 'flex', gap: 1, pt: 1, flexWrap: 'wrap' }}
                >
                    <TextField
                        autoFocus
                        size="small"
                        label={t('imageSearch.label')}
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                        inputProps={{
                            maxLength: MAX_SEARCH_LENGTH,
                            enterKeyHint: 'search',
                        }}
                        sx={{ flex: '1 1 12rem' }}
                    />
                    <Button type="submit" variant="contained">
                        {t('imageSearch.search')}
                    </Button>
                </Box>
                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: 1 }}
                >
                    {t('imageSearch.notice')}
                </Typography>
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1,
                        minHeight: '2.5rem',
                        my: 1,
                    }}
                >
                    {(results.isFetching || addingId !== undefined) && (
                        <CircularProgress size={20} aria-hidden />
                    )}
                    <Typography role="status">{status()}</Typography>
                    {searchProblem && !addProblem && !results.isFetching && (
                        <Button
                            onClick={() =>
                                void (results.isFetchNextPageError
                                    ? results.fetchNextPage()
                                    : results.refetch())
                            }
                        >
                            {t('imageSearch.tryAgain')}
                        </Button>
                    )}
                </Box>
                {images.length > 0 && (
                    <Box
                        component="ul"
                        ref={listRef}
                        aria-label={t('imageSearch.results')}
                        sx={{
                            listStyle: 'none',
                            p: 0,
                            m: 0,
                            display: 'grid',
                            gap: 2,
                            gridTemplateColumns:
                                'repeat(auto-fill, minmax(8.5rem, 1fr))',
                        }}
                    >
                        {images.map(({ pageId, imageUrl, credit }) => (
                            <Box component="li" key={pageId} minWidth={0}>
                                <ButtonBase
                                    onClick={() => void add(pageId)}
                                    aria-disabled={addingId !== undefined}
                                    sx={{
                                        display: 'block',
                                        width: '100%',
                                        textAlign: 'start',
                                        borderRadius: 1,
                                        border: 1,
                                        borderColor: 'divider',
                                        overflow: 'hidden',
                                        opacity:
                                            addingId === undefined ||
                                            addingId === pageId
                                                ? 1
                                                : 0.5,
                                        '&:hover': {
                                            borderColor: 'primary.main',
                                        },
                                        '&:focus-visible': {
                                            outline: '3px solid',
                                            outlineColor: 'primary.main',
                                            outlineOffset: '2px',
                                        },
                                    }}
                                >
                                    <Preview src={imageUrl} />
                                    <Box sx={{ p: 1 }}>
                                        <Typography
                                            variant="body2"
                                            sx={{ overflowWrap: 'anywhere' }}
                                        >
                                            {credit.title}
                                        </Typography>
                                        <Typography
                                            variant="caption"
                                            component="div"
                                            sx={{ overflowWrap: 'anywhere' }}
                                        >
                                            {[credit.license, credit.author]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </Typography>
                                    </Box>
                                </ButtonBase>
                                <Link
                                    href={credit.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    variant="caption"
                                >
                                    {t('imageCredit.source')}
                                    <VisuallyHidden>
                                        {`: ${credit.title}`}
                                    </VisuallyHidden>
                                    <NewTabHint />
                                </Link>
                            </Box>
                        ))}
                    </Box>
                )}
                {results.hasNextPage && !searchProblem && (
                    <Box sx={{ textAlign: 'center', mt: 2 }}>
                        <Button
                            variant="outlined"
                            onClick={loadMore}
                            aria-disabled={results.isFetching}
                        >
                            {t('imageSearch.loadMore')}
                        </Button>
                    </Box>
                )}
            </DialogContent>
        </Dialog>
    );
};

export default ImageSearchDialog;
