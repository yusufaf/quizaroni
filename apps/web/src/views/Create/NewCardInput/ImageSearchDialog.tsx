import { BrokenImage } from '@mui/icons-material';
import {
    Box,
    Button,
    ButtonBase,
    CircularProgress,
    Dialog,
    DialogContent,
    FormControlLabel,
    Link,
    Skeleton,
    Switch,
    TextField,
    Typography,
    useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useQueryClient } from '@tanstack/react-query';
import { NewTabHint } from 'components/DocsLink/DocsLink';
import GifFrame from 'components/GifImage/GifFrame';
import GifPlaybackButton from 'components/GifImage/GifPlaybackButton';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import type { CardFileMetadata, UUID } from 'shared/types';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import { randomUUID } from 'shared/utilities/uuid';
import { HttpError } from 'state/api/apiClient';
import { importImage, useImageSearch } from 'state/api/imagesAPI';
import ReportImageDialog from './ReportImageDialog';

const MAX_SEARCH_LENGTH = 200;

type Props = {
    association: 'term' | 'definition';
    cardUUID: UUID;
    /** Ids of adds that haven't succeeded yet. */
    importIds: Map<string, UUID>;
    initialSearch: string;
    onClose: () => void;
    /** After the closing animation, when focus can move. */
    onExited: () => void;
    onImageAdded: (file: CardFileMetadata, attached: boolean) => void;
    onUploadStart: (cardUUID: UUID) => () => void;
    open: boolean;
    studysetUUID: UUID;
};

type Problem = 'offline' | 'full' | 'busy' | 'failed';
const problemOf = (error: unknown): Problem => {
    if (!navigator.onLine) return 'offline';
    if (accountLimitMessage(error)) return 'full';
    return error instanceof HttpError && [429, 503, 504].includes(error.status)
        ? 'busy'
        : 'failed';
};

const isGifUrl = (url: string) => /\.gif$/i.test(url);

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
                <GifFrame isGif={isGifUrl(src)} fit="contain" fill>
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
                </GifFrame>
            )}
        </Box>
    );
};

const ImageSearchDialog = ({
    association,
    cardUUID,
    importIds,
    initialSearch,
    onClose,
    onExited,
    onImageAdded,
    onUploadStart,
    open,
    studysetUUID,
}: Props) => {
    const { t } = useTranslation();
    const queryClient = useQueryClient();
    const fullScreen = useMediaQuery(useTheme().breakpoints.down('sm'));

    const [text, setText] = useState(initialSearch.slice(0, MAX_SEARCH_LENGTH));
    const [search, setSearch] = useState('');
    const [animated, setAnimated] = useState(false);
    const results = useImageSearch(search, animated);
    const images = useMemo(() => {
        const all = results.data?.pages.flatMap((page) => page.images) ?? [];
        return [...new Map(all.map((image) => [image.pageId, image])).values()];
    }, [results.data]);
    const someHidden = results.data?.pages.some((page) => page.hidden);

    const [addingId, setAddingId] = useState<number>();
    const [addProblem, setAddProblem] = useState<Problem>();
    const isOpen = useRef(open);
    isOpen.current = open;

    // Load more and Try again can disappear, so focus moves on afterwards: to
    // the first new image, or else to another try or the status.
    const listRef = useRef<HTMLUListElement>(null);
    const retryRef = useRef<HTMLButtonElement>(null);
    const statusRef = useRef<HTMLParagraphElement>(null);
    const focusFrom = useRef<number>();
    useEffect(() => {
        const from = focusFrom.current;
        if (from === undefined || results.isFetching) return;
        focusFrom.current = undefined;
        const added = listRef.current?.children[from]?.querySelector('button');
        (added ?? retryRef.current ?? statusRef.current)?.focus();
        // A quick answer can arrive without isFetching ever changing here.
    }, [results.isFetching, results.data, results.error]);

    const [reporting, setReporting] = useState<{
        pageId: number;
        title: string;
        index: number;
    }>();
    // Where the reported image was, once it's gone from the list.
    const reportedIndex = useRef<number>();
    const afterReport = () => {
        const index = reportedIndex.current;
        reportedIndex.current = undefined;
        setReporting(undefined);
        // A cancelled report leaves focus on its own button.
        if (index === undefined) return;
        const next = listRef.current?.children[index]?.querySelector('button');
        (next ?? statusRef.current)?.focus();
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        // React passes this on to a form around the card editor, too.
        event.stopPropagation();
        const next = text.trim();
        if (!next || (next === search && results.isFetching)) return;
        setAddProblem(undefined);
        focusFrom.current = undefined;
        if (next !== search) setSearch(next);
        else if (results.isError) void results.refetch();
    };

    const changeAnimated = (next: boolean) => {
        setAddProblem(undefined);
        focusFrom.current = undefined;
        setAnimated(next);
    };

    const fetchMore = (fetch: () => Promise<unknown>) => {
        if (results.isFetching) return;
        setAddProblem(undefined);
        focusFrom.current = images.length;
        void fetch();
    };

    const add = async (pageId: number) => {
        if (addingId !== undefined) return;
        setAddingId(pageId);
        setAddProblem(undefined);
        const choice = `${association}:${pageId}`;
        const importId = importIds.get(choice) ?? randomUUID();
        importIds.set(choice, importId);
        const finishUpload = onUploadStart(cardUUID);
        try {
            const { attached, ...file } = await importImage({
                pageId,
                importId,
                studysetUUID,
                cardUUID,
                association,
            });
            importIds.delete(choice);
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
            else {
                toast.error(
                    t(accountLimitMessage(error) ?? 'imageSearch.addFailed')
                );
            }
        } finally {
            finishUpload();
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
            full: t('errors.storageFull'),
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
            if (results.hasNextPage) return t('imageSearch.noResultsYet');
            return someHidden
                ? t('imageSearch.nothingToShow')
                : t('imageSearch.noResults');
        }
        if (!results.data) return '';
        const count = t('imageSearch.resultCount', { count: images.length });
        if (!someHidden) return count;
        return (
            <>
                {count}{' '}
                <Box component="span" sx={{ display: 'block' }}>
                    {t('imageSearch.someHidden')}
                </Box>
            </>
        );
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
                <FormControlLabel
                    control={
                        <Switch
                            checked={animated}
                            onChange={(_, checked) => changeAnimated(checked)}
                        />
                    }
                    label={t('imageSearch.animatedOnly')}
                />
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
                    <Typography role="status" ref={statusRef} tabIndex={-1}>
                        {status()}
                    </Typography>
                    {searchProblem && !addProblem && !results.isFetching && (
                        <Button
                            ref={retryRef}
                            onClick={() =>
                                fetchMore(
                                    results.isFetchNextPageError
                                        ? results.fetchNextPage
                                        : results.refetch
                                )
                            }
                        >
                            {t('imageSearch.tryAgain')}
                        </Button>
                    )}
                </Box>
                {images.some(({ imageUrl }) => isGifUrl(imageUrl)) && (
                    <Box sx={{ mb: 1 }}>
                        <GifPlaybackButton />
                    </Box>
                )}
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
                        {images.map(({ pageId, imageUrl, credit }, index) => (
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
                                <Box
                                    sx={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        columnGap: 1,
                                    }}
                                >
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
                                    <Link
                                        component="button"
                                        type="button"
                                        variant="caption"
                                        color="text.secondary"
                                        aria-haspopup="dialog"
                                        aria-label={t('report.cardLabel', {
                                            title: credit.title,
                                        })}
                                        onClick={() => {
                                            reportedIndex.current = undefined;
                                            setReporting({
                                                pageId,
                                                title: credit.title,
                                                index,
                                            });
                                        }}
                                        sx={{ minHeight: 24, minWidth: 24 }}
                                    >
                                        {t('report.action')}
                                    </Link>
                                </Box>
                            </Box>
                        ))}
                    </Box>
                )}
                {results.hasNextPage && !searchProblem && (
                    <Box sx={{ textAlign: 'center', mt: 2 }}>
                        <Button
                            variant="outlined"
                            onClick={() => fetchMore(results.fetchNextPage)}
                            aria-disabled={results.isFetching}
                        >
                            {t('imageSearch.loadMore')}
                        </Button>
                    </Box>
                )}
            </DialogContent>
            {reporting && (
                <ReportImageDialog
                    image={reporting}
                    onReported={() => {
                        reportedIndex.current = reporting.index;
                    }}
                    onExited={afterReport}
                />
            )}
        </Dialog>
    );
};

export default ImageSearchDialog;
