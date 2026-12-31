import {
    Alert,
    Box,
    Button,
    Checkbox,
    CircularProgress,
    DialogContent,
    FormControl,
    FormControlLabel,
    InputLabel,
    MenuItem,
    Select,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material/';
import {
    UploadFile,
    Restore as RestoreIcon,
    CloudUpload as CloudUploadIcon,
} from '@mui/icons-material';
import { StyledDialogActions } from 'styles/AppStyles';
import TooltipIconButton from 'components/TooltipIconButton/TooltipIconButton';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import {
    type ReactNode,
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react';
import {
    hasLicenseConflict,
    mergeTextbookCredits,
    type SetLanguages,
    type TextbookCredit,
} from '@quizaroni/shared-types';
import type { Card, CardProgress } from 'shared/types';
import {
    processImport,
    CSV_FIELD_SEPARATOR,
    ImportFormat,
    ImportRowError,
} from 'utilities/importUtils';
import { decodeCsvBytes } from 'utilities/csv';
import { parseApkg, ApkgErrorKey, MAX_APKG_BYTES } from 'utilities/ankiApkg';
import {
    cleanTitle,
    detectImportFile,
    detectTextFormat,
    suggestTitle,
} from 'utilities/detectImport';
import {
    type AccountDownload,
    readAccountDownload,
} from 'shared/utilities/accountDownload';
import { type DeckGroup, mergeDeckGroups } from 'shared/utilities/importSets';
import { guardUnload } from 'utilities/guardUnload';
import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';
import ImportDeckPicker from './ImportDeckPicker';
import ImportDropZone from './ImportDropZone';
import ImportPreviewTable from './ImportPreviewTable';
import ImportRowErrorList from './ImportRowErrorList';
import SkippedMediaList from './SkippedMediaList';
import type { ImportMedia, SkippedMedia } from 'shared/utilities/ankiMedia';
import {
    DuplicateMatch,
    findImportDuplicates,
    matchableCards,
} from 'shared/utilities/duplicateCards';
import {
    ActionsRow,
    DropOverlay,
    EditorContainer,
    EditorHeader,
    PageActions,
    StyledTextarea,
} from './styles';

/** What a create-mode preview holds, for the parent's confirm step. */
export type ImportPreview = {
    // Only the ticked cards (of the included decks).
    cards: Card[];
    // One set per deck or restored set. Undefined when the cards make one set.
    decks?: DeckGroup[];
    // Of the one set the cards make. A deck has its own in its details.
    credits?: TextbookCredit[];
    languages?: SetLanguages;
    // Images and audio to add to the cards once their sets exist.
    media?: ImportMedia;
    // The review schedule of the cards that had one in Anki, by cardUUID.
    progress?: ReadonlyMap<string, CardProgress>;
    format: ImportFormat;
    suggestedTitle: string | null;
    onBack: () => void;
};

type Props =
    // Adds cards to a set being edited. Renders dialog sections, for use
    // inside a Dialog.
    | {
          mode: 'append';
          onImport: (
              cards: Card[],
              format: ImportFormat,
              credits?: TextbookCredit[],
              languages?: SetLanguages
          ) => void;
          existingCards?: Card[];
          existingCredits?: TextbookCredit[];
      }
    // Makes new sets. Renders plain page sections, works out the format of a
    // file by itself, and leaves the last step to the parent.
    | {
          mode: 'create';
          renderConfirm: (preview: ImportPreview) => ReactNode;
          inputFooter?: ReactNode;
      };

type ImportSource = {
    format: ImportFormat;
    text: string;
    apkgBytes: Uint8Array | null;
    fieldSeparator: string;
    rowSeparator: string;
    fileName: string | null;
    reversedCards?: boolean;
    // Set when the text is already known to be an account download.
    download?: AccountDownload | null;
};

// An Anki deck, or a set in an account download.
type SourceDeck = Omit<DeckGroup, 'title' | 'source'> & {
    name: string;
    // Images and audio left out of each card of a restored set.
    fileCounts?: number[];
};

// Where a deck's cards sit in the previewed cards.
type PreviewDeck = Omit<SourceDeck, 'cards'> & { start: number; count: number };

const NO_CARDS: Card[] = [];
const NO_MEDIA: ImportMedia = { files: new Map(), skipped: [] };

// A package whose cards all needed files that can't be imported comes with
// the list of them.
type SubmitError = string | { message: string; skippedMedia: SkippedMedia[] };

const CREATE_ACCEPT = '.apkg,.colpkg,.csv,.tsv,.txt,.text,.md,.markdown,.json';

// The order the format buttons appear in.
const FORMAT_ORDER: ImportFormat[] = [
    'json',
    'quizlet',
    'anki',
    'markdown',
    'apkg',
];
const TEXT_FORMATS = FORMAT_ORDER.filter((format) => format !== 'apkg');

// dropKey and placeholderKey belong to the text box, which .apkg doesn't have.
const FORMATS: Record<
    ImportFormat,
    {
        labelKey: ParseKeys<'common'>;
        hintKey: ParseKeys<'common'>;
        uploadKey: ParseKeys<'common'>;
        dropKey?: ParseKeys<'common'>;
        placeholderKey?: ParseKeys<'common'>;
        accept: string;
    }
> = {
    json: {
        labelKey: 'create.formatJson',
        hintKey: 'create.pasteOrUploadJson',
        uploadKey: 'create.uploadJsonFile',
        dropKey: 'create.dropJsonFile',
        placeholderKey: 'create.pasteJsonPlaceholder',
        accept: '.json',
    },
    quizlet: {
        labelKey: 'create.formatQuizlet',
        hintKey: 'create.quizletHint',
        uploadKey: 'create.uploadTextFile',
        dropKey: 'create.dropTextFile',
        placeholderKey: 'create.pastePlaceholderQuizlet',
        accept: '.txt,.csv,.tsv,.text',
    },
    anki: {
        labelKey: 'create.formatAnki',
        hintKey: 'create.ankiHint',
        uploadKey: 'create.uploadTextFile',
        dropKey: 'create.dropTextFile',
        placeholderKey: 'create.pastePlaceholderAnki',
        accept: '.txt,.csv,.tsv,.text',
    },
    markdown: {
        labelKey: 'create.formatMarkdown',
        hintKey: 'create.markdownHint',
        uploadKey: 'create.uploadMarkdownFile',
        dropKey: 'create.dropMarkdownFile',
        placeholderKey: 'create.pastePlaceholderMarkdown',
        accept: '.md,.markdown,.txt,.text',
    },
    apkg: {
        labelKey: 'create.formatApkg',
        hintKey: 'create.apkgHint',
        uploadKey: 'create.uploadApkgFile',
        accept: '.apkg',
    },
};

// Separator presets offered for Quizlet imports. Values are descriptors the
// importUtils parser understands (named tokens, a literal, or 'custom').
const FIELD_SEPARATORS: { value: string; labelKey: ParseKeys<'common'> }[] = [
    { value: 'tab', labelKey: 'create.sepTab' },
    { value: 'comma', labelKey: 'create.sepComma' },
    { value: CSV_FIELD_SEPARATOR, labelKey: 'create.sepCsv' },
    { value: 'space', labelKey: 'create.sepSpace' },
    { value: ' - ', labelKey: 'create.sepDash' },
    { value: 'custom', labelKey: 'create.sepCustom' },
];

// Maps parseApkg's stable, locale-independent error identifiers to i18n
// keys, so .apkg failures are localized like every other import format
// instead of showing the developer-facing English message from ankiApkg.ts.
const APKG_ERROR_KEY_TO_I18N: Record<ApkgErrorKey, ParseKeys<'common'>> = {
    tooLarge: 'create.apkgTooLarge',
    archiveUnreadable: 'create.apkgArchiveUnreadable',
    noCollection: 'create.apkgNoCollection',
    decompressFailed: 'create.apkgDecompressFailed',
    invalidCollection: 'create.apkgInvalidCollection',
    noCards: 'create.apkgNoCards',
};

const ROW_SEPARATORS: { value: string; labelKey: ParseKeys<'common'> }[] = [
    { value: 'newline', labelKey: 'create.sepNewline' },
    { value: 'semicolon', labelKey: 'create.sepSemicolon' },
    { value: 'blankline', labelKey: 'create.sepBlankLine' },
    { value: 'custom', labelKey: 'create.sepCustom' },
];

const validateLive = (value: string): string | null => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
        JSON.parse(trimmed);
        return null;
    } catch (e) {
        return (e as Error).message;
    }
};

// The import steps: choose a format, paste or upload, then preview. The parent
// decides what to do with the confirmed cards.
const ImportFlow = (props: Props) => {
    const { mode } = props;
    const isCreate = mode === 'create';
    const onImport = props.mode === 'append' ? props.onImport : undefined;
    const existingCards =
        (props.mode === 'append' && props.existingCards) || NO_CARDS;
    const existingCredits =
        props.mode === 'append' ? props.existingCredits : undefined;
    const { t } = useTranslation();
    const [jsonInputText, setJsonInputText] = useState<string>('');
    const [selectedFileName, setSelectedFileName] = useState<string | null>(
        null
    );
    const [liveError, setLiveError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<SubmitError | null>(null);
    const [isProcessing, setIsProcessing] = useState<boolean>(false);
    const [isParsingApkg, setIsParsingApkg] = useState<boolean>(false);
    const [isReading, setIsReading] = useState<boolean>(false);
    // Identifies the current read, so one that was replaced or cancelled can
    // tell when it finishes and drop its result.
    const readIdRef = useRef<number>(0);
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const dragCounterRef = useRef<number>(0);

    const [format, setFormat] = useState<ImportFormat>(
        isCreate ? 'quizlet' : 'json'
    );
    const [fieldSep, setFieldSep] = useState<string>('tab');
    const [fieldSepCustom, setFieldSepCustom] = useState<string>('');
    const [rowSep, setRowSep] = useState<string>('newline');
    const [rowSepCustom, setRowSepCustom] = useState<string>('');
    // Append mode only. In create mode a package goes straight to the preview,
    // so Preview always parses what the text box shows.
    const [apkgBytes, setApkgBytes] = useState<Uint8Array | null>(null);

    // Create mode: whether the last attempt came from a file, so its error can
    // show beside the drop zone.
    const [isFileAttempt, setIsFileAttempt] = useState<boolean>(false);
    // Create mode: the user picked a format or separator for the current text,
    // which detection must not override.
    const choseFormatRef = useRef<boolean>(false);
    // Create mode: the change about to arrive is a paste over everything.
    const replacedAllRef = useRef<boolean>(false);

    // Preview step: null while the user is still editing/uploading source
    // content; set once parsing succeeds, so the parsed cards can be
    // reviewed and individually deselected before onImport commits them.
    const [previewCards, setPreviewCards] = useState<Card[] | null>(null);
    // Where the previewed cards came from, which in create mode can differ
    // from what the input step holds.
    const [previewSource, setPreviewSource] = useState<{
        format: ImportFormat;
        suggestedTitle: string | null;
        // An account download, whose sets are restored under their own names.
        isDownload: boolean;
        emptySets: number;
        credits?: TextbookCredit[];
        languages?: SetLanguages;
        progress?: ReadonlyMap<string, CardProgress>;
    } | null>(null);
    const [selectedRows, setSelectedRows] = useState<boolean[]>([]);
    // Cards in a JSON file that had images or audio.
    const [mediaSkippedCount, setMediaSkippedCount] = useState<number>(0);
    const [media, setMedia] = useState<ImportMedia>(NO_MEDIA);
    // Computed once per parse, beside previewCards, so selection seeding and
    // the chips read the same result and a large .apkg is matched only once.
    const [duplicateMatches, setDuplicateMatches] = useState<
        (DuplicateMatch | null)[]
    >([]);
    const [rowErrors, setRowErrors] = useState<ImportRowError[]>([]);
    // Create mode, an Anki package with several decks or an account download:
    // where each deck's (or set's) cards sit in previewCards, which to import,
    // whether to merge them, and which one the table shows.
    const [previewDecks, setPreviewDecks] = useState<PreviewDeck[] | null>(
        null
    );
    const [includedDecks, setIncludedDecks] = useState<boolean[]>([]);
    const [mergeDecks, setMergeDecks] = useState<boolean>(false);
    const [shownDeck, setShownDeck] = useState<number>(0);
    // An Anki package: whether its extra cards (such as reversed ones) are
    // in, how many it has, and how many Image Occlusion notes were left out.
    const [reversedCards, setReversedCards] = useState<boolean>(false);
    const [reverseCardCount, setReverseCardCount] = useState<number>(0);
    const [imageOcclusionSkipped, setImageOcclusionSkipped] =
        useState<number>(0);
    // Toggling reversed cards parses the same package again, keeping the
    // deck choices by name.
    const lastApkgSourceRef = useRef<ImportSource | null>(null);
    const keptDeckStateRef = useRef<{
        included: Map<string, boolean>;
        shown: string | undefined;
        merge: boolean;
    } | null>(null);
    // Bumped when the preview is reset, so a parse that finishes afterwards
    // (Back pressed during a re-parse) is dropped.
    const parseGenerationRef = useRef<number>(0);

    const resolvedFieldSep = fieldSep === 'custom' ? fieldSepCustom : fieldSep;
    const resolvedRowSep = rowSep === 'custom' ? rowSepCustom : rowSep;

    const isBusy = isProcessing || isReading;

    const duplicateCounts = useMemo(() => {
        let skipped = 0;
        let possible = 0;
        const count = (start: number, end: number) => {
            for (let index = start; index < end; index++) {
                const match = duplicateMatches[index];
                if (!match) continue;
                if (match.autoDeselect) skipped++;
                else possible++;
            }
        };
        if (previewDecks) {
            // An unticked deck's duplicates won't be imported either way.
            previewDecks.forEach((deck, index) => {
                if (includedDecks[index]) {
                    count(deck.start, deck.start + deck.count);
                }
            });
        } else {
            count(0, duplicateMatches.length);
        }
        return { skipped, possible };
    }, [duplicateMatches, previewDecks, includedDecks]);

    const resetPreview = useCallback(() => {
        setPreviewCards(null);
        setPreviewSource(null);
        setSelectedRows([]);
        setMediaSkippedCount(0);
        setMedia(NO_MEDIA);
        setDuplicateMatches([]);
        setRowErrors([]);
        setPreviewDecks(null);
        setIncludedDecks([]);
        setMergeDecks(false);
        setShownDeck(0);
        setReversedCards(false);
        setReverseCardCount(0);
        setImageOcclusionSkipped(0);
        lastApkgSourceRef.current = null;
        keptDeckStateRef.current = null;
        parseGenerationRef.current += 1;
    }, []);

    const handleChange = useCallback(
        (e: React.ChangeEvent<HTMLTextAreaElement>) => {
            const value = e.target.value;
            setJsonInputText(value);
            setSubmitError(null);

            let nextFormat = format;
            if (isCreate) {
                const isNew = !jsonInputText.trim() || replacedAllRef.current;
                replacedAllRef.current = false;
                // The file no longer names what is in the box.
                if (isNew || !value.trim()) setSelectedFileName(null);
                if (isNew && value.trim() && !choseFormatRef.current) {
                    const detected = detectTextFormat(value);
                    nextFormat = detected.format;
                    setFormat(detected.format);
                    setFieldSep(detected.fieldSep);
                }
            }
            // Live syntax validation only applies to JSON; delimited formats
            // are validated on import.
            setLiveError(nextFormat === 'json' ? validateLive(value) : null);
        },
        [format, isCreate, jsonInputText]
    );

    const handlePaste = useCallback(
        (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
            const { selectionStart, selectionEnd, value } = e.currentTarget;
            replacedAllRef.current =
                selectionStart === 0 && selectionEnd === value.length;
        },
        []
    );

    const handleDragEnter = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current += 1;
        if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
            setIsDragging(true);
        }
    }, []);

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current -= 1;
        if (dragCounterRef.current === 0) {
            setIsDragging(false);
        }
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
    }, []);

    const cancelRead = useCallback(() => {
        readIdRef.current += 1;
        setIsReading(false);
    }, []);

    // Returns a function that applies the read's result, unless the read was
    // replaced or cancelled in the meantime.
    const startRead = useCallback(() => {
        const readId = ++readIdRef.current;
        setIsReading(true);
        return (apply: () => void) => {
            if (readId !== readIdRef.current) return;
            setIsReading(false);
            apply();
        };
    }, []);

    const handleFileUpload = useCallback(
        (file: File) => {
            if (format === 'json' && !/\.json$/i.test(file.name)) {
                setSubmitError(t('create.pleaseUploadJson'));
                return;
            }
            if (format === 'apkg' && !/\.apkg$/i.test(file.name)) {
                setSubmitError(t('create.pleaseUploadApkg'));
                return;
            }
            // Reject oversized files before reading them fully into memory
            // (parseApkg's own size guard runs after that read, too late to
            // avoid it).
            if (format === 'apkg' && file.size > MAX_APKG_BYTES) {
                setSubmitError(t('create.apkgTooLarge'));
                return;
            }
            setSubmitError(null);
            setSelectedFileName(file.name);
            resetPreview();
            // Text stays in its box until the file replaces it, so a failed
            // read doesn't lose what was pasted there.
            setApkgBytes(null);

            const finishRead = startRead();
            const handleReadError = () =>
                finishRead(() => {
                    setSubmitError(t('create.failedToReadFile'));
                    setSelectedFileName(null);
                });

            if (format === 'apkg') {
                const reader = new FileReader();
                reader.onload = (e) =>
                    finishRead(() => {
                        const buffer = e.target?.result as ArrayBuffer;
                        setApkgBytes(new Uint8Array(buffer));
                    });
                reader.onerror = handleReadError;
                reader.readAsArrayBuffer(file);
                return;
            }

            // Decode CSVs ourselves so Excel's windows-1252 output keeps its
            // accents; other text files keep readAsText, which honours a
            // UTF-16 BOM.
            if (format === 'quizlet' && /\.csv$/i.test(file.name)) {
                file.arrayBuffer()
                    .then((buffer) =>
                        finishRead(() => {
                            setFieldSep(CSV_FIELD_SEPARATOR);
                            setJsonInputText(decodeCsvBytes(buffer));
                            setLiveError(null);
                        })
                    )
                    .catch(handleReadError);
                return;
            }

            const reader = new FileReader();
            reader.onload = (e) =>
                finishRead(() => {
                    const text = (e.target?.result as string) ?? '';
                    // Pretty-print JSON uploads; leave delimited text untouched.
                    if (format === 'json') {
                        try {
                            const parsed = JSON.parse(text);
                            setJsonInputText(JSON.stringify(parsed, null, 4));
                            setLiveError(null);
                        } catch {
                            setJsonInputText(text);
                            setLiveError(validateLive(text));
                        }
                    } else {
                        // A CSV choice left over from an earlier .csv upload
                        // would misparse a Quizlet .txt/.tsv export.
                        if (format === 'quizlet') {
                            setFieldSep((prev) =>
                                prev === CSV_FIELD_SEPARATOR ? 'tab' : prev
                            );
                        }
                        setJsonInputText(text);
                        setLiveError(null);
                    }
                });
            reader.onerror = handleReadError;
            reader.readAsText(file);
        },
        [format, t, resetPreview, startRead]
    );

    const handleFormatChange = useCallback(
        (_e: React.MouseEvent<HTMLElement>, next: ImportFormat | null) => {
            if (!next) return;
            cancelRead();
            setFormat(next);
            setSubmitError(null);
            setApkgBytes(null);
            choseFormatRef.current = true;
            // On the import page the file names the set, and it is still the
            // source of the text.
            if (!isCreate) setSelectedFileName(null);
            resetPreview();
            // Re-run live validation under the new format's rules.
            setLiveError(next === 'json' ? validateLive(jsonInputText) : null);
        },
        [jsonInputText, resetPreview, cancelRead, isCreate]
    );

    const handleFieldSepChange = useCallback((value: string) => {
        choseFormatRef.current = true;
        setFieldSep(value);
    }, []);

    const handleRowSepChange = useCallback((value: string) => {
        choseFormatRef.current = true;
        setRowSep(value);
    }, []);

    const handleReset = useCallback(() => {
        cancelRead();
        setJsonInputText('');
        setSelectedFileName(null);
        setLiveError(null);
        setSubmitError(null);
        setApkgBytes(null);
        choseFormatRef.current = false;
        resetPreview();
    }, [resetPreview, cancelRead]);

    // Parses a source (text or .apkg bytes) into cards and moves the flow into
    // the preview step, rather than importing immediately: nothing is imported
    // until the user confirms from the preview.
    const parseSource = useCallback(
        async (source: ImportSource) => {
            const { format, text, apkgBytes, fieldSeparator } = source;
            const generation = parseGenerationRef.current;
            setIsProcessing(true);
            setIsParsingApkg(format === 'apkg');
            setSubmitError(null);

            const finish = () => {
                setIsProcessing(false);
                setIsParsingApkg(false);
            };
            const fail = (message: SubmitError) => {
                keptDeckStateRef.current = null;
                setSubmitError(message);
                finish();
            };
            const showPreview = (
                parsed: Card[],
                {
                    decks,
                    download,
                    credits,
                    languages,
                    media = NO_MEDIA,
                    progress,
                }: {
                    decks?: SourceDeck[];
                    download?: AccountDownload;
                    credits?: TextbookCredit[];
                    languages?: SetLanguages;
                    media?: ImportMedia;
                    progress?: ReadonlyMap<string, CardProgress>;
                } = {}
            ) => {
                const kept = keptDeckStateRef.current;
                keptDeckStateRef.current = null;
                let cards = parsed;
                let skipped = 0;
                if (isCreate) {
                    // Another account's image keys would make the server
                    // refuse the whole set.
                    cards = parsed.map((card) => {
                        if (card.files.length === 0) return card;
                        skipped++;
                        return { ...card, files: [] };
                    });
                }
                let ranges: PreviewDeck[] = [];
                if (isCreate && decks && (download || decks.length > 1)) {
                    let start = 0;
                    ranges = decks.map(
                        ({ name, cards, categories, details, fileCounts }) => {
                            const range = {
                                name,
                                categories,
                                details,
                                fileCounts,
                                start,
                                count: cards.length,
                            };
                            start += cards.length;
                            return range;
                        }
                    );
                }
                // Per deck, since the table shows one deck at a time and its
                // duplicate chips name rows of that deck. A restored set keeps
                // its repeats: they were in the original.
                const matchable = matchableCards(cards, media.files);
                let matches: (DuplicateMatch | null)[];
                if (download) {
                    matches = cards.map(() => null);
                } else if (ranges.length > 0) {
                    matches = ranges.flatMap((range) =>
                        findImportDuplicates(
                            matchable.slice(
                                range.start,
                                range.start + range.count
                            ),
                            existingCards
                        )
                    );
                } else {
                    matches = findImportDuplicates(matchable, existingCards);
                }
                setPreviewCards(cards);
                setPreviewDecks(ranges.length > 0 ? ranges : null);
                setIncludedDecks(
                    ranges.map(
                        (range) => kept?.included.get(range.name) ?? true
                    )
                );
                setMergeDecks(kept?.merge ?? false);
                setShownDeck(
                    Math.max(
                        0,
                        ranges.findIndex((range) => range.name === kept?.shown)
                    )
                );
                setPreviewSource({
                    format: download ? 'json' : format,
                    suggestedTitle:
                        isCreate && !download
                            ? suggestTitle(format, text, source.fileName)
                            : null,
                    isDownload: Boolean(download),
                    emptySets: download?.emptySets ?? 0,
                    credits,
                    languages,
                    progress,
                });
                setDuplicateMatches(matches);
                setSelectedRows(matches.map((match) => !match?.autoDeselect));
                setMediaSkippedCount(skipped);
                setMedia(media);
                finish();
            };

            if (format === 'apkg') {
                if (!apkgBytes) {
                    fail(t('create.pleaseUploadApkg'));
                    return;
                }

                const result = await parseApkg(apkgBytes, {
                    reversedCards: source.reversedCards ?? false,
                    includeMedia: isCreate,
                });
                if (generation !== parseGenerationRef.current) {
                    finish();
                    return;
                }
                const { errorKey } = result;
                if (result.error) {
                    const failWith = (message: string) => {
                        const skippedMedia =
                            errorKey === 'noCards' ? result.media.skipped : [];
                        fail(
                            skippedMedia.length > 0
                                ? { message, skippedMedia }
                                : message
                        );
                    };
                    if (
                        errorKey === 'noCards' &&
                        result.imageOcclusionSkipped > 0
                    ) {
                        failWith(
                            t('create.apkgNoCardsImageOcclusion', {
                                count: result.imageOcclusionSkipped,
                            })
                        );
                        return;
                    }
                    failWith(
                        t(
                            errorKey
                                ? APKG_ERROR_KEY_TO_I18N[errorKey]
                                : 'create.apkgParseFailed'
                        )
                    );
                    return;
                }

                setReverseCardCount(result.reverseCardCount);
                setImageOcclusionSkipped(result.imageOcclusionSkipped);
                setReversedCards(source.reversedCards ?? false);
                lastApkgSourceRef.current = source;
                showPreview(result.cards, {
                    decks: result.decks,
                    media: result.media,
                    progress: result.progress,
                });
                return;
            }

            // Whatever format is chosen: only a download has its marker.
            const download =
                source.download ??
                (isCreate ? readAccountDownload(text) : null);
            if (download) {
                if (!download.sets) {
                    fail(t('import.downloadNoSets'));
                    return;
                }
                if (download.sets.length === 0) {
                    fail(t('import.downloadEmpty'));
                    return;
                }
                setRowErrors([]);
                setReverseCardCount(0);
                setImageOcclusionSkipped(0);
                showPreview(
                    download.sets.flatMap((set) => set.cards),
                    {
                        decks: download.sets.map(({ title, ...set }) => ({
                            ...set,
                            name: title || t('import.defaultTitle'),
                        })),
                        download,
                    }
                );
                return;
            }

            if (!text.trim()) {
                fail(t('create.provideJsonContent'));
                return;
            }

            // Untrimmed, so leading blank lines still count toward the row
            // numbers in rowErrors; the parsers trim each row themselves.
            const {
                cards,
                error: importError,
                rowErrors: parsedRowErrors,
                credits,
                languages,
            } = processImport(text, format, {
                fieldSeparator,
                rowSeparator: source.rowSeparator,
            });
            if (importError) {
                fail(
                    format === 'quizlet' &&
                        fieldSeparator === CSV_FIELD_SEPARATOR
                        ? t('create.csvNoCards')
                        : importError
                );
                return;
            }
            if (cards.length === 0) {
                fail(t('create.noValidCardsFound'));
                return;
            }

            setRowErrors(parsedRowErrors ?? []);
            setReverseCardCount(0);
            setImageOcclusionSkipped(0);
            showPreview(cards, { credits, languages });
        },
        [existingCards, isCreate, t]
    );

    const handleParse = useCallback(async () => {
        // Preview stays focusable while busy, so it can still be pressed.
        if (isBusy) return;
        setIsFileAttempt(false);
        await parseSource({
            format,
            text: jsonInputText,
            apkgBytes,
            fieldSeparator: resolvedFieldSep,
            rowSeparator: resolvedRowSep,
            fileName: selectedFileName,
        });
    }, [
        jsonInputText,
        format,
        resolvedFieldSep,
        resolvedRowSep,
        apkgBytes,
        selectedFileName,
        isBusy,
        parseSource,
    ]);

    // Create mode: works out what a file is and goes straight to its preview.
    const handleCreateFile = useCallback(
        (file: File, count: number) => {
            setIsFileAttempt(true);
            if (count > 1) {
                setSubmitError(t('import.oneFileOnly'));
                return;
            }
            if (file.size > MAX_APKG_BYTES) {
                setSubmitError(t('import.fileTooLarge'));
                return;
            }
            setSubmitError(null);

            const finishRead = startRead();
            file.arrayBuffer()
                .then((buffer) =>
                    finishRead(() => {
                        const detected = detectImportFile(
                            file.name,
                            new Uint8Array(buffer)
                        );
                        if (!detected) {
                            setSubmitError(t('import.unsupportedFile'));
                            return;
                        }
                        if (detected.format === 'apkg') {
                            void parseSource({
                                format: 'apkg',
                                text: '',
                                apkgBytes: detected.bytes,
                                fieldSeparator: '',
                                rowSeparator: '',
                                fileName: file.name,
                            });
                            return;
                        }

                        const { format, fieldSep, text } = detected;
                        const source: ImportSource = {
                            format,
                            text,
                            apkgBytes: null,
                            fieldSeparator: fieldSep,
                            rowSeparator: 'newline',
                            fileName: file.name,
                        };
                        // Never shown in the text box: it can be many MB, and
                        // holds the account's details.
                        const download = readAccountDownload(text);
                        if (download) {
                            void parseSource({ ...source, download });
                            return;
                        }

                        // Kept in the input step too, so a wrong guess can be
                        // corrected there.
                        choseFormatRef.current = false;
                        setFormat(format);
                        setFieldSep(fieldSep);
                        setRowSep('newline');
                        setJsonInputText(text);
                        setSelectedFileName(file.name);
                        setLiveError(
                            format === 'json' ? validateLive(text) : null
                        );
                        void parseSource(source);
                    })
                )
                .catch(() =>
                    finishRead(() =>
                        setSubmitError(t('create.failedToReadFile'))
                    )
                );
        },
        [parseSource, startRead, t]
    );

    const handleFile = useCallback(
        (file: File | null | undefined, count: number) => {
            // Ignore files while an import is already in flight (mirrors the
            // upload IconButton's disabled={isProcessing}), so a mid-parse
            // drop can't clobber the bytes/file the current import is using.
            if (isProcessing || !file) return;
            if (isCreate) handleCreateFile(file, count);
            // handleFileUpload enforces the .json requirement for JSON imports.
            else handleFileUpload(file);
        },
        [handleCreateFile, handleFileUpload, isCreate, isProcessing]
    );

    const handleDrop = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
            dragCounterRef.current = 0;
            const { files } = e.dataTransfer;
            handleFile(files.item(0), files.length);
        },
        [handleFile]
    );

    // The page has no dialog around it that would warn about leaving.
    useEffect(
        () => (isCreate && isBusy ? guardUnload() : undefined),
        [isCreate, isBusy]
    );

    const selectedCards = useMemo(
        () => (previewCards ?? []).filter((_, index) => selectedRows[index]),
        [previewCards, selectedRows]
    );

    const handleConfirmImport = useCallback(() => {
        if (selectedCards.length === 0) return;

        onImport?.(
            selectedCards,
            format,
            previewSource?.credits,
            previewSource?.languages
        );
    }, [selectedCards, onImport, format, previewSource]);

    const handleBackToEdit = useCallback(() => {
        resetPreview();
    }, [resetPreview]);

    const handleReversedChange = useCallback(
        (next: boolean) => {
            const source = lastApkgSourceRef.current;
            if (isBusy || !source) return;
            keptDeckStateRef.current = previewDecks
                ? {
                      included: new Map(
                          previewDecks.map((deck, index) => [
                              deck.name,
                              includedDecks[index] ?? true,
                          ])
                      ),
                      shown: previewDecks[shownDeck]?.name,
                      merge: mergeDecks,
                  }
                : null;
            void parseSource({ ...source, reversedCards: next });
        },
        [
            isBusy,
            previewDecks,
            includedDecks,
            shownDeck,
            mergeDecks,
            parseSource,
        ]
    );

    const handleToggleRow = useCallback((index: number) => {
        setSelectedRows((prev) => {
            const next = [...prev];
            next[index] = !next[index];
            return next;
        });
    }, []);

    const handleToggleRange = useCallback(
        (start: number, count: number, next: boolean) => {
            setSelectedRows((prev) =>
                prev.map((value, index) =>
                    index >= start && index < start + count ? next : value
                )
            );
        },
        []
    );

    const handleToggleDeck = useCallback((index: number) => {
        setIncludedDecks((prev) =>
            prev.map((value, i) => (i === index ? !value : value))
        );
    }, []);

    const handleToggleAllDecks = useCallback((next: boolean) => {
        setIncludedDecks((prev) => prev.map(() => next));
    }, []);

    const isDownload = previewSource?.isDownload ?? false;
    const emptySets = previewSource?.emptySets ?? 0;
    // Of the ticked cards in the ticked sets.
    const filesLeftOut = (previewDecks ?? [])
        .flatMap((deck, index) =>
            includedDecks[index]
                ? (deck.fileCounts ?? []).filter(
                      (_count, i) => selectedRows[deck.start + i]
                  )
                : []
        )
        .reduce((sum, count) => sum + count, 0);

    // The ticked cards of each included deck, under the deck's name.
    const deckGroups = useMemo<DeckGroup[]>(
        () =>
            (previewDecks ?? []).flatMap((deck, index) => {
                if (!includedDecks[index]) return [];
                const cards = (previewCards ?? [])
                    .slice(deck.start, deck.start + deck.count)
                    .filter((_card, i) => selectedRows[deck.start + i]);
                if (cards.length === 0) return [];
                if (!isDownload) {
                    return [
                        { title: cleanTitle(deck.name) ?? deck.name, cards },
                    ];
                }
                const { name, categories, details } = deck;
                return [
                    { title: name, cards, categories, details, source: index },
                ];
            }),
        [previewDecks, includedDecks, previewCards, selectedRows, isDownload]
    );

    const confirmedCards = useMemo(() => {
        if (!previewDecks) return selectedCards;
        return mergeDecks
            ? mergeDeckGroups(deckGroups, media.files)
            : deckGroups.flatMap((group) => group.cards);
    }, [previewDecks, mergeDecks, deckGroups, selectedCards, media]);

    const mediaFound = useMemo(
        () =>
            confirmedCards.reduce(
                (sum, card) =>
                    sum + (media.files.get(card.cardUUID)?.length ?? 0),
                0
            ),
        [confirmedCards, media]
    );

    const handleToggleAllRows = useCallback(
        (next: boolean) => {
            setSelectedRows(
                Array.from({ length: previewCards?.length ?? 0 }, () => next)
            );
        },
        [previewCards]
    );

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                if (jsonInputText.trim() && !liveError) {
                    void handleParse();
                }
            }
        },
        [handleParse, jsonInputText, liveError]
    );

    const isPreviewStep = previewCards !== null;

    const parseDisabled =
        !isReading &&
        (Boolean(liveError) ||
            (format === 'apkg' ? !apkgBytes : !jsonInputText.trim()));

    const selectedCount = selectedCards.length;

    const shownDeckRange = previewDecks?.[shownDeck];
    const shownRange = shownDeckRange && {
        start: shownDeckRange.start,
        end: shownDeckRange.start + shownDeckRange.count,
    };

    const { hintKey, uploadKey, dropKey, placeholderKey, accept } =
        FORMATS[format];
    const placeholder =
        placeholderKey &&
        (format === 'json'
            ? `${t(placeholderKey)}\n\n💡 ${t('create.dragDropHint')}`
            : t(placeholderKey));

    const textId = useId();
    const hintId = useId();
    const liveErrorId = useId();

    // Even if the set already has both licenses, since that may not be saved
    // yet. Cards without a credit have no part in it.
    const hasConflict =
        !isCreate &&
        previewSource?.credits !== undefined &&
        hasLicenseConflict(
            mergeTextbookCredits(existingCredits, previewSource.credits)
        );

    let statusText = '';
    if (isPreviewStep) {
        statusText = [
            t('create.previewFoundCards', { count: previewCards.length }),
            duplicateCounts.skipped > 0 &&
                t('create.previewDuplicateCount', {
                    count: duplicateCounts.skipped,
                }),
            duplicateCounts.possible > 0 &&
                t('create.previewPossibleDuplicateCount', {
                    count: duplicateCounts.possible,
                }),
            rowErrors.length > 0 &&
                t('create.previewRowErrors', { count: rowErrors.length }),
            mediaFound > 0 && t('create.apkgMediaFound', { count: mediaFound }),
            mediaSkippedCount + media.skipped.length > 0 &&
                t('create.apkgMediaSkipped', {
                    count: mediaSkippedCount + media.skipped.length,
                }),
            previewSource?.format === 'apkg' &&
                imageOcclusionSkipped > 0 &&
                t('create.apkgImageOcclusionSkipped', {
                    count: imageOcclusionSkipped,
                }),
            filesLeftOut > 0 &&
                t('import.filesLeftOut', { count: filesLeftOut }),
            emptySets > 0 && t('import.emptySetsLeftOut', { count: emptySets }),
            hasConflict && t('create.importLicenseConflict'),
        ]
            .filter(Boolean)
            .join('. ');
    } else if (isParsingApkg) {
        statusText = t('create.parsingApkg');
    }

    // Changing step unmounts the button that was pressed, so focus moves to
    // the new step's heading. Focus goes first: moving it after the status
    // changes would cut the announcement off.
    const [status, setStatus] = useState('');
    const headingRef = useRef<HTMLHeadingElement>(null);
    const prevStepRef = useRef(isPreviewStep);
    useEffect(() => {
        if (prevStepRef.current !== isPreviewStep) {
            prevStepRef.current = isPreviewStep;
            headingRef.current?.focus();
        }
        setStatus(statusText);
    }, [isPreviewStep, statusText]);

    const fileInput = (
        <input
            ref={fileInputRef}
            type="file"
            accept={isCreate ? CREATE_ACCEPT : accept}
            hidden
            onChange={(e) => {
                const { files } = e.target;
                handleFile(files?.[0], files?.length ?? 0);
                e.target.value = '';
            }}
        />
    );

    const submitAlert =
        submitError &&
        (typeof submitError === 'string' ? (
            <Alert severity="error">{submitError}</Alert>
        ) : (
            <>
                <Alert severity="error">{submitError.message}</Alert>
                <SkippedMediaList skipped={submitError.skippedMedia} />
            </>
        ));
    const errorAtDropZone = isCreate && isFileAttempt && !isPreviewStep;

    const Content = mode === 'append' ? DialogContent : Box;
    const Actions = mode === 'append' ? StyledDialogActions : PageActions;

    return (
        <>
            <Content>
                <EditorContainer>
                    {/* Mounted for both steps so screen readers notice the
                        text change. */}
                    <VisuallyHidden role="status">{status}</VisuallyHidden>
                    <Typography
                        component={mode === 'append' ? 'h3' : 'h2'}
                        variant="subtitle1"
                        ref={headingRef}
                        tabIndex={-1}
                        sx={{ '&:focus': { outline: 'none' } }}
                    >
                        {isPreviewStep
                            ? t('create.importStepPreview')
                            : t('create.importStepInput')}
                    </Typography>
                    {isPreviewStep ? (
                        <>
                            <Typography variant="body2" color="text.secondary">
                                {t('create.previewFoundCards', {
                                    count: previewCards.length,
                                })}
                                {duplicateCounts.skipped > 0 && (
                                    <>
                                        {' '}
                                        •{' '}
                                        {t('create.previewDuplicateCount', {
                                            count: duplicateCounts.skipped,
                                        })}
                                    </>
                                )}
                                {duplicateCounts.possible > 0 && (
                                    <>
                                        {' '}
                                        •{' '}
                                        {t(
                                            'create.previewPossibleDuplicateCount',
                                            { count: duplicateCounts.possible }
                                        )}
                                    </>
                                )}
                            </Typography>
                            {hasConflict && (
                                <Alert severity="warning" role="none">
                                    {t('create.importLicenseConflict')}
                                </Alert>
                            )}
                            {rowErrors.length > 0 && (
                                <ImportRowErrorList errors={rowErrors} />
                            )}
                            {mediaFound > 0 && (
                                <Alert severity="info" role="none">
                                    {t('create.apkgMediaFound', {
                                        count: mediaFound,
                                    })}
                                </Alert>
                            )}
                            {media.skipped.length > 0 && (
                                <SkippedMediaList skipped={media.skipped} />
                            )}
                            {mediaSkippedCount > 0 && (
                                <Alert severity="info" role="none">
                                    {t('create.apkgMediaSkipped', {
                                        count: mediaSkippedCount,
                                    })}
                                </Alert>
                            )}
                            {previewSource?.format === 'apkg' &&
                                imageOcclusionSkipped > 0 && (
                                    <Alert severity="info" role="none">
                                        {t('create.apkgImageOcclusionSkipped', {
                                            count: imageOcclusionSkipped,
                                        })}
                                    </Alert>
                                )}
                            {filesLeftOut > 0 && (
                                <Alert severity="info" role="none">
                                    {t('import.filesLeftOut', {
                                        count: filesLeftOut,
                                    })}
                                </Alert>
                            )}
                            {emptySets > 0 && (
                                <Alert severity="info" role="none">
                                    {t('import.emptySetsLeftOut', {
                                        count: emptySets,
                                    })}
                                </Alert>
                            )}
                            {previewSource?.format === 'apkg' &&
                                reverseCardCount > 0 && (
                                    <FormControlLabel
                                        control={
                                            <Checkbox
                                                size="small"
                                                checked={reversedCards}
                                                onChange={(event) =>
                                                    handleReversedChange(
                                                        event.target.checked
                                                    )
                                                }
                                                inputProps={{
                                                    'aria-disabled':
                                                        isBusy || undefined,
                                                }}
                                            />
                                        }
                                        label={t('create.apkgReversedCards', {
                                            count: reverseCardCount,
                                        })}
                                    />
                                )}
                            {shownRange ? (
                                <>
                                    <ImportDeckPicker
                                        kind={isDownload ? 'sets' : 'decks'}
                                        decks={(previewDecks ?? []).map(
                                            (deck) => ({
                                                name: deck.name,
                                                count: deck.count,
                                            })
                                        )}
                                        included={includedDecks}
                                        onToggle={handleToggleDeck}
                                        onToggleAll={handleToggleAllDecks}
                                        merge={mergeDecks}
                                        onMergeChange={setMergeDecks}
                                        shown={shownDeck}
                                        onShow={setShownDeck}
                                    />
                                    <ImportPreviewTable
                                        key={shownDeck}
                                        cards={previewCards.slice(
                                            shownRange.start,
                                            shownRange.end
                                        )}
                                        selected={selectedRows.slice(
                                            shownRange.start,
                                            shownRange.end
                                        )}
                                        duplicateMatches={duplicateMatches.slice(
                                            shownRange.start,
                                            shownRange.end
                                        )}
                                        existingCards={existingCards}
                                        media={media.files}
                                        onToggle={(index) =>
                                            handleToggleRow(
                                                shownRange.start + index
                                            )
                                        }
                                        onToggleAll={(next) =>
                                            handleToggleRange(
                                                shownRange.start,
                                                shownRange.end -
                                                    shownRange.start,
                                                next
                                            )
                                        }
                                        onPage
                                    />
                                </>
                            ) : (
                                <ImportPreviewTable
                                    cards={previewCards}
                                    selected={selectedRows}
                                    duplicateMatches={duplicateMatches}
                                    existingCards={existingCards}
                                    media={media.files}
                                    onToggle={handleToggleRow}
                                    onToggleAll={handleToggleAllRows}
                                    onPage={isCreate}
                                />
                            )}
                        </>
                    ) : (
                        <>
                            {isCreate && (
                                <>
                                    <ImportDropZone
                                        prompt={t('import.dropPrompt')}
                                        detail={t('import.dropTypes')}
                                        busyText={
                                            isParsingApkg
                                                ? t('create.parsingApkg')
                                                : isReading &&
                                                  t('create.readingFile')
                                        }
                                        ariaDisabled={isProcessing}
                                        minHeight="12rem"
                                        onClick={() => {
                                            if (isProcessing) return;
                                            fileInputRef.current?.click();
                                        }}
                                        onDropFile={handleFile}
                                    />
                                    {fileInput}
                                    {errorAtDropZone && submitAlert}
                                    <Typography
                                        component="h3"
                                        variant="subtitle1"
                                        sx={{ mt: '0.5rem' }}
                                    >
                                        {t('import.pasteHeading')}
                                    </Typography>
                                </>
                            )}
                            <ToggleButtonGroup
                                value={format}
                                exclusive
                                onChange={handleFormatChange}
                                size="small"
                                color="primary"
                                fullWidth
                                aria-label={t('create.importFormat')}
                                disabled={isProcessing}
                            >
                                {(isCreate ? TEXT_FORMATS : FORMAT_ORDER).map(
                                    (value) => (
                                        <ToggleButton key={value} value={value}>
                                            {t(FORMATS[value].labelKey)}
                                        </ToggleButton>
                                    )
                                )}
                            </ToggleButtonGroup>

                            {format === 'quizlet' && (
                                <Box
                                    sx={{
                                        display: 'flex',
                                        gap: '1rem',
                                        flexWrap: 'wrap',
                                    }}
                                >
                                    <FormControl
                                        size="small"
                                        sx={{ minWidth: 180, flex: 1 }}
                                    >
                                        <InputLabel id="import-field-sep-label">
                                            {t('create.termDefSeparator')}
                                        </InputLabel>
                                        <Select
                                            labelId="import-field-sep-label"
                                            label={t('create.termDefSeparator')}
                                            value={fieldSep}
                                            onChange={(e) =>
                                                handleFieldSepChange(
                                                    e.target.value as string
                                                )
                                            }
                                        >
                                            {FIELD_SEPARATORS.map((opt) => (
                                                <MenuItem
                                                    key={opt.value}
                                                    value={opt.value}
                                                >
                                                    {t(opt.labelKey)}
                                                </MenuItem>
                                            ))}
                                        </Select>
                                    </FormControl>
                                    {fieldSep === 'custom' && (
                                        <TextField
                                            size="small"
                                            label={t('create.customSeparator')}
                                            value={fieldSepCustom}
                                            onChange={(e) =>
                                                setFieldSepCustom(
                                                    e.target.value
                                                )
                                            }
                                            sx={{ width: 140 }}
                                        />
                                    )}
                                    {/* CSV quoting decides where rows end. */}
                                    {fieldSep !== CSV_FIELD_SEPARATOR && (
                                        <FormControl
                                            size="small"
                                            sx={{ minWidth: 180, flex: 1 }}
                                        >
                                            <InputLabel id="import-row-sep-label">
                                                {t('create.rowSeparatorLabel')}
                                            </InputLabel>
                                            <Select
                                                labelId="import-row-sep-label"
                                                label={t(
                                                    'create.rowSeparatorLabel'
                                                )}
                                                value={rowSep}
                                                onChange={(e) =>
                                                    handleRowSepChange(
                                                        e.target.value as string
                                                    )
                                                }
                                            >
                                                {ROW_SEPARATORS.map((opt) => (
                                                    <MenuItem
                                                        key={opt.value}
                                                        value={opt.value}
                                                    >
                                                        {t(opt.labelKey)}
                                                    </MenuItem>
                                                ))}
                                            </Select>
                                        </FormControl>
                                    )}
                                    {fieldSep !== CSV_FIELD_SEPARATOR &&
                                        rowSep === 'custom' && (
                                            <TextField
                                                size="small"
                                                label={t(
                                                    'create.customSeparator'
                                                )}
                                                value={rowSepCustom}
                                                onChange={(e) =>
                                                    setRowSepCustom(
                                                        e.target.value
                                                    )
                                                }
                                                sx={{ width: 140 }}
                                            />
                                        )}
                                </Box>
                            )}

                            <EditorHeader>
                                <Typography
                                    id={hintId}
                                    variant="body2"
                                    color="text.secondary"
                                >
                                    {selectedFileName
                                        ? t('create.selectedFile', {
                                              filename: selectedFileName,
                                          })
                                        : t(hintKey)}
                                </Typography>
                                <ActionsRow>
                                    {!isCreate && (
                                        <TooltipIconButton
                                            label={t(uploadKey)}
                                            size="small"
                                            onClick={() =>
                                                fileInputRef.current?.click()
                                            }
                                            disabled={isProcessing}
                                        >
                                            <UploadFile />
                                        </TooltipIconButton>
                                    )}
                                    <TooltipIconButton
                                        label={t('create.clearEditor')}
                                        size="small"
                                        onClick={handleReset}
                                        disabled={
                                            isProcessing ||
                                            (!jsonInputText && !isReading)
                                        }
                                    >
                                        <RestoreIcon />
                                    </TooltipIconButton>
                                    {!isCreate && fileInput}
                                </ActionsRow>
                            </EditorHeader>

                            {format === 'apkg' ? (
                                <ImportDropZone
                                    prompt={t('create.apkgDropPrompt')}
                                    busyText={
                                        isProcessing && t('create.parsingApkg')
                                    }
                                    disabled={isProcessing}
                                    minHeight="18rem"
                                    onClick={() =>
                                        fileInputRef.current?.click()
                                    }
                                    onDropFile={handleFile}
                                />
                            ) : (
                                <Box>
                                    <Typography
                                        component="label"
                                        htmlFor={textId}
                                        variant="subtitle2"
                                        sx={{
                                            display: 'block',
                                            mb: '0.5rem',
                                        }}
                                    >
                                        {t('create.importTextLabel')}
                                    </Typography>
                                    <Box sx={{ position: 'relative' }}>
                                        <StyledTextarea
                                            id={textId}
                                            aria-describedby={
                                                liveError
                                                    ? `${hintId} ${liveErrorId}`
                                                    : hintId
                                            }
                                            aria-invalid={Boolean(liveError)}
                                            value={jsonInputText}
                                            onChange={handleChange}
                                            onKeyDown={handleKeyDown}
                                            onPaste={
                                                isCreate
                                                    ? handlePaste
                                                    : undefined
                                            }
                                            hasError={Boolean(liveError)}
                                            isDragging={isDragging}
                                            spellCheck={false}
                                            autoComplete="off"
                                            autoCorrect="off"
                                            autoCapitalize="off"
                                            placeholder={placeholder}
                                            disabled={isProcessing}
                                            // Not disabled, which would drop
                                            // focus.
                                            readOnly={isReading}
                                            onDragEnter={handleDragEnter}
                                            onDragLeave={handleDragLeave}
                                            onDragOver={handleDragOver}
                                            onDrop={handleDrop}
                                        />
                                        {isDragging && dropKey && (
                                            <DropOverlay elevation={0}>
                                                <CloudUploadIcon
                                                    sx={{
                                                        fontSize: 56,
                                                        color: 'primary.main',
                                                        mb: 1,
                                                    }}
                                                />
                                                <Typography
                                                    variant="h6"
                                                    color="primary.main"
                                                    fontWeight="medium"
                                                >
                                                    {isCreate
                                                        ? t(
                                                              'import.dropOverlay'
                                                          )
                                                        : t(dropKey)}
                                                </Typography>
                                            </DropOverlay>
                                        )}
                                    </Box>
                                </Box>
                            )}

                            {liveError && (
                                // Read with the textarea, not announced on
                                // every keystroke.
                                <Alert
                                    id={liveErrorId}
                                    severity="warning"
                                    variant="outlined"
                                    role="none"
                                >
                                    <Typography
                                        variant="caption"
                                        sx={{ fontFamily: 'monospace' }}
                                    >
                                        {liveError}
                                    </Typography>
                                </Alert>
                            )}
                        </>
                    )}

                    {!errorAtDropZone && submitAlert}
                </EditorContainer>
            </Content>
            {props.mode === 'create' && previewSource ? (
                props.renderConfirm({
                    ...previewSource,
                    cards: confirmedCards,
                    media,
                    decks: previewDecks && !mergeDecks ? deckGroups : undefined,
                    onBack: handleBackToEdit,
                })
            ) : (
                <Actions>
                    {isPreviewStep ? (
                        <>
                            <Button onClick={handleBackToEdit}>
                                {t('create.previewBack')}
                            </Button>
                            <Button
                                variant="contained"
                                onClick={handleConfirmImport}
                                disabled={selectedCount === 0}
                            >
                                {selectedCount > 0
                                    ? t('create.previewImportCount', {
                                          count: selectedCount,
                                      })
                                    : t('create.previewNoneSelected')}
                            </Button>
                        </>
                    ) : (
                        <Button
                            variant="contained"
                            onClick={() => void handleParse()}
                            disabled={parseDisabled}
                            aria-disabled={isBusy || undefined}
                            startIcon={
                                isBusy ? (
                                    <CircularProgress
                                        size={20}
                                        color="inherit"
                                        aria-hidden
                                    />
                                ) : undefined
                            }
                        >
                            {isBusy
                                ? t('create.readingFile')
                                : t('create.preview')}
                        </Button>
                    )}
                </Actions>
            )}
            {props.mode === 'create' && !isPreviewStep && props.inputFooter}
        </>
    );
};

export default ImportFlow;
