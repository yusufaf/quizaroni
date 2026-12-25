import {
    Alert,
    Button,
    Checkbox,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    FormControl,
    FormControlLabel,
    Select,
    TextField,
} from '@mui/material/';
import { Card, Studyset } from 'shared/types';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import {
    DOWNLOAD_FILE_TYPES,
    MIME_TYPES,
    DEFAULT_CSV_HEADERS,
    METADATA_CSV_HEADERS,
    DEFAULT_USER_RESPONSE,
    isOfficeFileType,
    MAX_POWERPOINT_CARDS,
    type OfficeFileType,
} from 'shared/constants';
import { DownloadDialogContent } from '../styles';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { useGetUser } from 'state/api/usersAPI';
import { useTranslation } from 'react-i18next';
import { downloadTypeItems } from 'shared/components/downloadTypeItems';
import { downloadFile } from 'shared/utilities/general';
import { buildStudysetJSON } from 'shared/utilities/exportUtils';
import type { OfficeFileBuilder } from 'shared/utilities/office/officeText';

// Each builder brings a large library, so it loads when it's first used.
const OFFICE_BUILDERS: Record<
    OfficeFileType,
    () => Promise<OfficeFileBuilder>
> = {
    XLSX: async () =>
        (await import('shared/utilities/office/officeExcel')).buildExcelFile,
    DOCX: async () =>
        (await import('shared/utilities/office/officeWord')).buildWordFile,
    PPTX: async () =>
        (await import('shared/utilities/office/officePowerPoint'))
            .buildPowerPointFile,
};

type Props = {
    onClose: () => void;
    open: boolean;
    studyset: Studyset;
};

const DownloadSetModal = ({ open, onClose, studyset }: Props) => {
    const { t } = useTranslation();
    const {
        data: {
            user: { metadata: { defaultDownloadFormat } = {} } = {},
        } = DEFAULT_USER_RESPONSE,
    } = useGetUser();

    // The dialog mounts before the set and the user have loaded, so both
    // defaults are worked out on every render instead of kept in state.
    const [chosenFileType, setChosenFileType] = useState<string | null>(null);
    const downloadFileType =
        chosenFileType ?? defaultDownloadFormat ?? DOWNLOAD_FILE_TYPES.JSON;
    const [includeMetadata, setIncludeMetadata] = useState<boolean>(false);
    const [includeNotes, setIncludeNotes] = useState<boolean>(false);
    const [customFileName, setCustomFileName] = useState<string | null>(null);
    const [isBuilding, setIsBuilding] = useState<boolean>(false);
    const [error, setError] = useState<'load' | 'build' | null>(null);

    const cardCount = studyset.cards?.length ?? 0;
    const tooManyCards =
        downloadFileType === DOWNLOAD_FILE_TYPES.PPTX &&
        cardCount > MAX_POWERPOINT_CARDS;
    const isBlocked = isBuilding || tooManyCards;

    // Moves on when the dialog closes, so a build still running is dropped.
    const buildId = useRef(0);
    useEffect(
        () => () => {
            buildId.current++;
        },
        []
    );

    const handleClose = () => {
        buildId.current++;
        setIsBuilding(false);
        setError(null);
        onClose();
    };

    const downloadOfficeFile = async (
        fileType: OfficeFileType,
        fileName: string,
        downloadedOn: string
    ) => {
        const id = ++buildId.current;
        const isCurrent = () => id === buildId.current;
        setIsBuilding(true);
        setError(null);

        let failure: 'load' | 'build' = 'load';
        try {
            const build = await OFFICE_BUILDERS[fileType]();
            // Building blocks the page, so let the progress message show and a
            // waiting Cancel click land first.
            await new Promise((resolve) => setTimeout(resolve, 50));
            if (!isCurrent()) return;
            failure = 'build';
            const { blob, truncated } = await build(studyset, {
                includeMetadata,
                includeNotes,
                downloadedOn,
            });
            if (!isCurrent()) return;
            downloadFile(blob, fileName, MIME_TYPES[fileType]!);
            if (truncated) toast.warning(t('dialogs.download.textCut'));
            handleClose();
        } catch (cause) {
            if (!isCurrent()) return;
            console.error('Office export failed:', cause);
            setError(failure);
            setIsBuilding(false);
        }
    };

    const handleDownloadSet = () => {
        if (isBlocked) return;
        const { description, labels, title, cards } = studyset;
        const label = labels?.join(', ') ?? '';
        const fileExtension = downloadFileType.toLowerCase();
        const fileName = `${customFileName || title + '_Studyset'}.${fileExtension}`;
        const downloadTimestamp = new Date().toLocaleString().replace(',', '');

        if (isOfficeFileType(downloadFileType)) {
            void downloadOfficeFile(
                downloadFileType,
                fileName,
                downloadTimestamp
            );
            return;
        }

        let blobData: string;

        const metadata = {
            title,
            description,
            label,
            downloadedOn: downloadTimestamp,
        };

        switch (downloadFileType) {
            case DOWNLOAD_FILE_TYPES.CSV: {
                const headers: string = includeMetadata
                    ? `${METADATA_CSV_HEADERS}, ${DEFAULT_CSV_HEADERS}${includeNotes ? ', Notes' : ''}`
                    : `${DEFAULT_CSV_HEADERS}${includeNotes ? ', Notes' : ''}`;

                const studysetCSV: string[] = cards.reduce(
                    (acc: string[], card: Card, index) => {
                        const { term, definition, notes } = card;

                        let startString = '';
                        if (includeMetadata && index === 0) {
                            startString = Object.values(metadata).join(',');
                        } else if (includeMetadata) {
                            startString = [
                                ...Array(Object.values(metadata).length).keys(),
                            ]
                                .map(() => '#')
                                .join(',');
                        }
                        const csvStrings = [term, definition];

                        if (includeNotes) {
                            const notesText =
                                notes.length > 0
                                    ? notes.map((n) => n.text).join('; ')
                                    : '';
                            csvStrings.push(notesText);
                        }

                        if (startString) {
                            csvStrings.unshift(startString);
                        }
                        acc.push(csvStrings.join(','));
                        return acc;
                    },
                    []
                );
                const csvData = [headers, ...studysetCSV].join('\n');
                blobData = csvData;
                break;
            }
            case DOWNLOAD_FILE_TYPES.TXT: {
                const cardText = cards.map((card: Card, index: number) => {
                    const { definition, term, notes } = card;
                    const termString = `Term: ${term}`;
                    const definitionString = `Definition: ${definition}`;

                    let cardContent = `Card ${
                        index + 1
                    }:\n\t ${termString} \n\t ${definitionString}`;

                    if (includeNotes && notes.length > 0) {
                        const notesString = notes
                            .map((n) => `\t\t- ${n.text}`)
                            .join('\n');
                        cardContent += `\n\t Notes:\n${notesString}`;
                    }

                    return cardContent + ' \n';
                });

                const newLineSeparatedCardText = `${cardText.join('\n')}`;
                let textData: string = `${newLineSeparatedCardText}`;
                if (includeMetadata) {
                    const metadataText = `Title: ${title}\nDescription: ${description}\nLabel: ${label}\nDownloaded on: ${downloadTimestamp} \n\n`;
                    textData = `${metadataText}${newLineSeparatedCardText}`;
                }
                blobData = textData;
                break;
            }
            case DOWNLOAD_FILE_TYPES.JSON: {
                blobData = buildStudysetJSON(cards, {
                    includeNotes,
                    metadata: includeMetadata ? metadata : undefined,
                });
                break;
            }
            case DOWNLOAD_FILE_TYPES.MD: {
                const cardText = cards.map((card: Card, index: number) => {
                    const { definition, term, notes } = card;

                    let cardMarkdown = `## Card ${
                        index + 1
                    }\n\n**Term:** ${term}\n\n**Definition:** ${definition}`;

                    if (includeNotes && notes.length > 0) {
                        const notesMarkdown = notes
                            .map((n) => `- ${n.text}`)
                            .join('\n');
                        cardMarkdown += `\n\n**Notes:**\n${notesMarkdown}`;
                    }

                    return cardMarkdown + '\n\n';
                });
                const cardsMarkdownText = `${cardText.join('\n')}`;
                let mdData = cardsMarkdownText;
                if (includeMetadata) {
                    const metadataText = `# ${title}\n\n## Description\n${description}\n\n## Label\n${label}\n\n## Downloaded on\n${downloadTimestamp}\n\n`;
                    mdData = `${metadataText}${mdData}`;
                }

                blobData = mdData;
                break;
            }
            case DOWNLOAD_FILE_TYPES.ANKI: {
                // Anki CSV format: Front (Term), Back (Definition), Tags (Categories)
                const ankiHeaders = 'Front,Back,Tags';

                const ankiCards: string[] = cards.map((card: Card) => {
                    const { term, definition, categories } = card;
                    // Escape quotes and handle multiline for CSV compatibility
                    const front = term.replace(/"/g, '""').replace(/\n/g, ' ');
                    const back = definition
                        .replace(/"/g, '""')
                        .replace(/\n/g, ' ');
                    const tags = categories?.join(' ') || '';
                    return `"${front}","${back}","${tags}"`;
                });

                let ankiData = [ankiHeaders, ...ankiCards].join('\n');

                if (includeMetadata) {
                    const metadataComment = `# Anki Deck: ${title}\n# Description: ${description.replace(/\n/g, ' ')}\n# Created from Quizaroni on ${downloadTimestamp}\n`;
                    ankiData = `${metadataComment}${ankiData}`;
                }

                blobData = ankiData;
                break;
            }
            default:
                return;
        }

        downloadFile(
            blobData,
            fileName,
            MIME_TYPES[downloadFileType] ?? 'application/json'
        );
        handleClose();
    };

    return (
        <Dialog open={open} onClose={handleClose}>
            <StandardDialogTitle
                title={t('dialogs.download.title')}
                onClose={handleClose}
            />
            <DownloadDialogContent>
                <DialogContentText>
                    {t('dialogs.download.chooseFormat')}
                </DialogContentText>
                <FormControl
                    sx={{
                        marginTop: '1rem',
                    }}
                >
                    <Select
                        onChange={(e) => {
                            setChosenFileType(e.target.value);
                            setError(null);
                        }}
                        value={downloadFileType}
                        disabled={isBuilding}
                    >
                        {downloadTypeItems}
                    </Select>
                </FormControl>
                <TextField
                    label={t('dialogs.download.fileName', {
                        defaultValue: 'File Name',
                    })}
                    value={customFileName ?? `${studyset.title ?? ''}_Studyset`}
                    onChange={(e) => setCustomFileName(e.target.value)}
                    disabled={isBuilding}
                    fullWidth
                    margin="normal"
                />
                <FormControlLabel
                    label={t('dialogs.download.includeMetadata')}
                    control={
                        <Checkbox
                            checked={includeMetadata}
                            disabled={isBuilding}
                            onChange={(e) =>
                                setIncludeMetadata(e.target.checked)
                            }
                        />
                    }
                />
                <FormControlLabel
                    label={t('dialogs.download.includeNotes')}
                    control={
                        <Checkbox
                            checked={includeNotes}
                            disabled={isBuilding}
                            onChange={(e) => setIncludeNotes(e.target.checked)}
                        />
                    }
                />
                {error && (
                    <Alert severity="error">
                        {error === 'load'
                            ? t('dialogs.download.loadFailed')
                            : t('dialogs.download.buildFailed')}
                    </Alert>
                )}
                {tooManyCards && (
                    <Alert severity="info">
                        {t('dialogs.download.tooManyCards', {
                            limit: MAX_POWERPOINT_CARDS,
                            total: cardCount,
                        })}
                    </Alert>
                )}
                <DialogContentText role="status">
                    {isBuilding && t('dialogs.download.preparing')}
                </DialogContentText>
            </DownloadDialogContent>
            <DialogActions>
                <Button onClick={handleClose} variant="outlined">
                    {t('buttons.cancel')}
                </Button>
                {/* aria-disabled, because disabling it would drop focus. */}
                <Button
                    onClick={handleDownloadSet}
                    variant="contained"
                    aria-disabled={isBlocked}
                    startIcon={
                        isBuilding && (
                            <CircularProgress size={16} color="inherit" />
                        )
                    }
                    sx={{ opacity: isBlocked ? 0.6 : 1 }}
                >
                    {t('buttons.download')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default DownloadSetModal;
