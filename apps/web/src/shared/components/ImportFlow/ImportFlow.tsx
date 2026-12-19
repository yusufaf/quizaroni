import {
    Alert,
    Box,
    Button,
    ButtonBase,
    CircularProgress,
    DialogContent,
    FormControl,
    IconButton,
    InputLabel,
    MenuItem,
    Select,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from '@mui/material/';
import {
    UploadFile,
    Restore as RestoreIcon,
    CloudUpload as CloudUploadIcon,
} from '@mui/icons-material';
import { StyledDialogActions } from 'styles/AppStyles';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react';
import { Card } from 'shared/types';
import {
    processImport,
    CSV_FIELD_SEPARATOR,
    ImportFormat,
    ImportRowError,
} from 'utilities/importUtils';
import { decodeCsvBytes } from 'utilities/csv';
import { parseApkg, ApkgErrorKey, MAX_APKG_BYTES } from 'utilities/ankiApkg';
import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';
import ImportPreviewTable from './ImportPreviewTable';
import ImportRowErrorList from './ImportRowErrorList';
import {
    DuplicateMatch,
    findImportDuplicates,
} from 'shared/utilities/duplicateCards';
import {
    ActionsRow,
    DropOverlay,
    EditorContainer,
    EditorHeader,
    PageActions,
    StyledTextarea,
} from './styles';

type Props = {
    // 'append' renders dialog sections, for use inside a Dialog; 'create'
    // renders plain page sections.
    mode: 'append' | 'create';
    onImport: (cards: Card[], format: ImportFormat) => void;
    existingCards?: Card[];
};

// The order the format buttons appear in.
const FORMAT_ORDER: ImportFormat[] = [
    'json',
    'quizlet',
    'anki',
    'markdown',
    'apkg',
];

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
const ImportFlow = ({ mode, onImport, existingCards = [] }: Props) => {
    const { t } = useTranslation();
    const [jsonInputText, setJsonInputText] = useState<string>('');
    const [selectedFileName, setSelectedFileName] = useState<string | null>(
        null
    );
    const [liveError, setLiveError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [isProcessing, setIsProcessing] = useState<boolean>(false);
    const [isReading, setIsReading] = useState<boolean>(false);
    // Identifies the current read, so one that was replaced or cancelled can
    // tell when it finishes and drop its result.
    const readIdRef = useRef<number>(0);
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const dragCounterRef = useRef<number>(0);

    const [format, setFormat] = useState<ImportFormat>('json');
    const [fieldSep, setFieldSep] = useState<string>('tab');
    const [fieldSepCustom, setFieldSepCustom] = useState<string>('');
    const [rowSep, setRowSep] = useState<string>('newline');
    const [rowSepCustom, setRowSepCustom] = useState<string>('');
    const [apkgBytes, setApkgBytes] = useState<Uint8Array | null>(null);

    // Preview step: null while the user is still editing/uploading source
    // content; set once parsing succeeds, so the parsed cards can be
    // reviewed and individually deselected before onImport commits them.
    const [previewCards, setPreviewCards] = useState<Card[] | null>(null);
    const [selectedRows, setSelectedRows] = useState<boolean[]>([]);
    const [mediaSkippedCount, setMediaSkippedCount] = useState<number>(0);
    // Computed once per parse, beside previewCards, so selection seeding and
    // the chips read the same result and a large .apkg is matched only once.
    const [duplicateMatches, setDuplicateMatches] = useState<
        (DuplicateMatch | null)[]
    >([]);
    const [rowErrors, setRowErrors] = useState<ImportRowError[]>([]);

    const resolvedFieldSep = fieldSep === 'custom' ? fieldSepCustom : fieldSep;
    const resolvedRowSep = rowSep === 'custom' ? rowSepCustom : rowSep;

    const isBusy = isProcessing || isReading;

    const duplicateCounts = useMemo(() => {
        let skipped = 0;
        let possible = 0;
        for (const match of duplicateMatches) {
            if (!match) continue;
            if (match.autoDeselect) skipped++;
            else possible++;
        }
        return { skipped, possible };
    }, [duplicateMatches]);

    const resetPreview = useCallback(() => {
        setPreviewCards(null);
        setSelectedRows([]);
        setMediaSkippedCount(0);
        setDuplicateMatches([]);
        setRowErrors([]);
    }, []);

    const handleChange = useCallback(
        (e: React.ChangeEvent<HTMLTextAreaElement>) => {
            const value = e.target.value;
            setJsonInputText(value);
            // Live syntax validation only applies to JSON; delimited formats
            // are validated on import.
            setLiveError(format === 'json' ? validateLive(value) : null);
            setSubmitError(null);
        },
        [format]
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

            const readId = ++readIdRef.current;
            setIsReading(true);
            const finishRead = (apply: () => void) => {
                if (readId !== readIdRef.current) return;
                setIsReading(false);
                apply();
            };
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
        [format, t, resetPreview]
    );

    const handleFormatChange = useCallback(
        (_e: React.MouseEvent<HTMLElement>, next: ImportFormat | null) => {
            if (!next) return;
            cancelRead();
            setFormat(next);
            setSubmitError(null);
            setApkgBytes(null);
            setSelectedFileName(null);
            resetPreview();
            // Re-run live validation under the new format's rules.
            setLiveError(next === 'json' ? validateLive(jsonInputText) : null);
        },
        [jsonInputText, resetPreview, cancelRead]
    );

    const handleDrop = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
            dragCounterRef.current = 0;

            // Ignore drops while an import is already in flight (mirrors the
            // upload IconButton's disabled={isProcessing}), so a mid-parse
            // drop can't clobber the bytes/file the current import is using.
            if (isProcessing) return;

            const files = e.dataTransfer.files;
            if (files && files.length > 0) {
                const file = files.item(0);
                if (!file) return;
                // handleFileUpload enforces the .json requirement for JSON imports.
                handleFileUpload(file);
            }
        },
        [handleFileUpload, isProcessing]
    );

    const handleReset = useCallback(() => {
        cancelRead();
        setJsonInputText('');
        setSelectedFileName(null);
        setLiveError(null);
        setSubmitError(null);
        setApkgBytes(null);
        resetPreview();
    }, [resetPreview, cancelRead]);

    // Parses the current source (text or .apkg bytes) into cards and moves
    // the flow into the preview step, rather than importing immediately -
    // onImport is only called once the user confirms from the preview.
    const handleParse = useCallback(async () => {
        // Preview stays focusable while busy, so it can still be pressed.
        if (isBusy) return;
        setIsProcessing(true);
        setSubmitError(null);

        const seedSelection = (cards: Card[]) => {
            const matches = findImportDuplicates(cards, existingCards);
            setPreviewCards(cards);
            setDuplicateMatches(matches);
            setSelectedRows(matches.map((match) => !match?.autoDeselect));
        };

        if (format === 'apkg') {
            if (!apkgBytes) {
                setSubmitError(t('create.pleaseUploadApkg'));
                setIsProcessing(false);
                return;
            }

            const {
                cards,
                error: importError,
                errorKey,
                mediaSkippedCount: skippedCount,
            } = await parseApkg(apkgBytes);
            if (importError) {
                setSubmitError(
                    t(
                        errorKey
                            ? APKG_ERROR_KEY_TO_I18N[errorKey]
                            : 'create.apkgParseFailed'
                    )
                );
                setIsProcessing(false);
                return;
            }

            seedSelection(cards);
            setMediaSkippedCount(skippedCount);
            setIsProcessing(false);
            return;
        }

        if (!jsonInputText.trim()) {
            setSubmitError(t('create.provideJsonContent'));
            setIsProcessing(false);
            return;
        }

        // Untrimmed, so leading blank lines still count toward the row
        // numbers in rowErrors; the parsers trim each row themselves.
        const {
            cards,
            error: importError,
            rowErrors: parsedRowErrors,
        } = processImport(jsonInputText, format, {
            fieldSeparator: resolvedFieldSep,
            rowSeparator: resolvedRowSep,
        });
        if (importError) {
            setSubmitError(
                format === 'quizlet' && fieldSep === CSV_FIELD_SEPARATOR
                    ? t('create.csvNoCards')
                    : importError
            );
            setIsProcessing(false);
            return;
        }
        if (cards.length === 0) {
            setSubmitError(t('create.noValidCardsFound'));
            setIsProcessing(false);
            return;
        }

        seedSelection(cards);
        setRowErrors(parsedRowErrors ?? []);
        setIsProcessing(false);
    }, [
        jsonInputText,
        format,
        fieldSep,
        resolvedFieldSep,
        resolvedRowSep,
        apkgBytes,
        existingCards,
        isBusy,
        t,
    ]);

    const handleConfirmImport = useCallback(() => {
        if (!previewCards) return;
        const cardsToImport = previewCards.filter(
            (_, index) => selectedRows[index]
        );
        if (cardsToImport.length === 0) return;

        onImport(cardsToImport, format);
    }, [previewCards, selectedRows, onImport, format]);

    const handleBackToEdit = useCallback(() => {
        resetPreview();
    }, [resetPreview]);

    const handleToggleRow = useCallback((index: number) => {
        setSelectedRows((prev) => {
            const next = [...prev];
            next[index] = !next[index];
            return next;
        });
    }, []);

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

    const selectedCount = selectedRows.filter(Boolean).length;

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
            mediaSkippedCount > 0 &&
                t('create.apkgMediaSkipped', { count: mediaSkippedCount }),
        ]
            .filter(Boolean)
            .join('. ');
    } else if (isProcessing && format === 'apkg') {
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
                            {rowErrors.length > 0 && (
                                <ImportRowErrorList errors={rowErrors} />
                            )}
                            {mediaSkippedCount > 0 && (
                                <Alert severity="info" role="none">
                                    {t('create.apkgMediaSkipped', {
                                        count: mediaSkippedCount,
                                    })}
                                </Alert>
                            )}
                            <ImportPreviewTable
                                cards={previewCards}
                                selected={selectedRows}
                                duplicateMatches={duplicateMatches}
                                existingCards={existingCards}
                                onToggle={handleToggleRow}
                                onToggleAll={handleToggleAllRows}
                            />
                        </>
                    ) : (
                        <>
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
                                {FORMAT_ORDER.map((value) => (
                                    <ToggleButton key={value} value={value}>
                                        {t(FORMATS[value].labelKey)}
                                    </ToggleButton>
                                ))}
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
                                                setFieldSep(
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
                                                    setRowSep(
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
                                    <Tooltip title={t(uploadKey)}>
                                        <span>
                                            <IconButton
                                                size="small"
                                                aria-label={t(uploadKey)}
                                                onClick={() =>
                                                    fileInputRef.current?.click()
                                                }
                                                disabled={isProcessing}
                                            >
                                                <UploadFile />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                    <Tooltip title={t('create.clearEditor')}>
                                        <span>
                                            <IconButton
                                                size="small"
                                                aria-label={t(
                                                    'create.clearEditor'
                                                )}
                                                onClick={handleReset}
                                                disabled={
                                                    isProcessing ||
                                                    (!jsonInputText &&
                                                        !isReading)
                                                }
                                            >
                                                <RestoreIcon />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept={accept}
                                        hidden
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) handleFileUpload(file);
                                            e.target.value = '';
                                        }}
                                    />
                                </ActionsRow>
                            </EditorHeader>

                            {format === 'apkg' ? (
                                // The drag handlers sit outside the button: a
                                // disabled button gets no pointer events, and
                                // the browser would open a file dropped then.
                                <Box
                                    onDragEnter={handleDragEnter}
                                    onDragLeave={handleDragLeave}
                                    onDragOver={handleDragOver}
                                    onDrop={handleDrop}
                                    sx={{ position: 'relative' }}
                                >
                                    <ButtonBase
                                        onClick={() =>
                                            fileInputRef.current?.click()
                                        }
                                        disabled={isProcessing}
                                        sx={{
                                            width: '100%',
                                            minHeight: '18rem',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '0.75rem',
                                            border: '2px dashed',
                                            borderColor: isDragging
                                                ? 'primary.main'
                                                : 'divider',
                                            borderRadius: '0.5rem',
                                            transition:
                                                'border-color 0.2s ease',
                                        }}
                                    >
                                        <CloudUploadIcon
                                            sx={{
                                                fontSize: 48,
                                                color: isDragging
                                                    ? 'primary.main'
                                                    : 'text.secondary',
                                            }}
                                        />
                                        <Typography
                                            component="span"
                                            variant="body2"
                                            color={
                                                isDragging
                                                    ? 'primary.main'
                                                    : 'text.secondary'
                                            }
                                            align="center"
                                        >
                                            {t('create.apkgDropPrompt')}
                                        </Typography>
                                        {isProcessing && (
                                            <Typography
                                                component="span"
                                                variant="caption"
                                                color="text.secondary"
                                            >
                                                {t('create.parsingApkg')}
                                            </Typography>
                                        )}
                                    </ButtonBase>
                                </Box>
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
                                                    {t(dropKey)}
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

                    {submitError && (
                        <Alert severity="error">{submitError}</Alert>
                    )}
                </EditorContainer>
            </Content>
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
                        {isBusy ? t('create.readingFile') : t('create.preview')}
                    </Button>
                )}
            </Actions>
        </>
    );
};

export default ImportFlow;
