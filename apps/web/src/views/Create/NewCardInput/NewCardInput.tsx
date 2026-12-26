import { Add, DragIndicator } from '@mui/icons-material';
import FileUpload from 'components/FileUpload/FileUpload';
import type {
    Card,
    CardFileMetadata,
    CardSide,
    TODO,
    UUID,
} from 'shared/types';
import {
    Dispatch,
    DragEvent,
    SetStateAction,
    memo,
    useMemo,
    useState,
    useRef,
    useCallback,
} from 'react';
import AddAudioButton from './AddAudioButton';
import AddImageButton from './AddImageButton';
import FilePreview from './FilePreview';
import ImagePreview from './ImagePreview';
import ImageSearchDialog from './ImageSearchDialog';
import RecordDialog from './RecordDialog';
import {
    AUDIO_ACCEPT,
    IMAGE_ACCEPT,
    sortUploads,
    type UploadKind,
} from './uploadRules';
import {
    AddCardBelowButton,
    BottomActions,
    NewCard,
    NewCardDefinition,
    NewCardInputField,
    NewCardInputs,
    NewCardLabel,
    NewCardRow,
    NewCardTerm,
} from '../CreateSetStyles';
import useFileUpload from 'hooks/useFileUpload';
import NewCardHeader from './NewCardHeader';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import { addCard, addFileToCard } from 'shared/utilities/createUtils';
import { fileKind } from 'shared/utilities/cardFiles';
import { DuplicateKind } from 'shared/utilities/duplicateCards';
import { useParams } from 'react-router-dom';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    IconButton,
    Tooltip,
} from '@mui/material';
import { SimpleFlexContainer } from 'shared/styles/AppStyles';
import { styled } from '@mui/system';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { isHttpStatus } from 'state/api/apiClient';
import { useImageSearchEnabled } from 'state/api/imagesAPI';
import { useGetUser } from 'state/api/usersAPI';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';

const ImagePreviewGrid = styled('div')({
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.75rem',
    marginTop: '0.75rem',
});

type Props = {
    card: Card;
    /** Read at click time, so the card input does not re-render on every edit. */
    getActionsStack: () => TODO[];
    getCreatedSetCards: () => Card[];
    duplicateKind?: DuplicateKind;
    duplicateOfNumber?: number;
    index: number;
    isLast: boolean;
    onColorChange: (event: any, property: string, index: number) => void;
    /** The server already added this upload to the stored card. */
    onFileAttached: (cardUUID: UUID, file: CardFileMetadata) => void;
    setActionsStack: Dispatch<SetStateAction<TODO[]>>;
    setCreatedSetCards: Dispatch<SetStateAction<Card[]>>;
    updateCardValue: (index: number, property: string, value: any) => void;
};
const NewCardInput = ({
    card,
    getActionsStack,
    getCreatedSetCards,
    duplicateKind,
    duplicateOfNumber,
    index,
    isLast,
    onColorChange,
    onFileAttached,
    setActionsStack,
    setCreatedSetCards,
    updateCardValue,
}: Props) => {
    const { t } = useTranslation();
    const {
        data: {
            user: { metadata: { confirmDestructiveActions = true } = {} } = {},
        } = DEFAULT_USER_RESPONSE,
    } = useGetUser();
    const {
        cardUUID,
        term,
        definition,
        backgroundColor = '',
        textColor = '',
    } = card;

    const { id: studysetUUID = '' } = useParams();

    const setStateCallback = setCreatedSetCards;

    const onFileUploaded = useCallback(
        (file: CardFileMetadata, attached: boolean) => {
            if (attached) onFileAttached(cardUUID, file);
            setCreatedSetCards((cards) => addFileToCard(cards, cardUUID, file));
        },
        [cardUUID, onFileAttached, setCreatedSetCards]
    );

    const { uploadFile } = useFileUpload({
        cardUUID,
        studysetUUID,
        onFileUploaded,
    });

    const termFileInputRef = useRef<HTMLInputElement>(null);
    const definitionFileInputRef = useRef<HTMLInputElement>(null);

    const imageSearchEnabled = useImageSearchEnabled();
    const termImageButtonRef = useRef<HTMLButtonElement>(null);
    const definitionImageButtonRef = useRef<HTMLButtonElement>(null);
    const [imageSearch, setImageSearch] = useState<{
        association: 'term' | 'definition';
        open: boolean;
    }>();

    // Kept while the dialog is closed, so a repeated choice is stored once.
    const importIds = useRef(new Map<string, UUID>());

    const openImageSearch = (association: 'term' | 'definition') =>
        setImageSearch({ association, open: true });

    const handleImageSearchExited = () => {
        // The menu item that opened the dialog is gone, so focus goes here.
        (imageSearch?.association === 'definition'
            ? definitionImageButtonRef
            : termImageButtonRef
        ).current?.focus();
        setImageSearch(undefined);
    };

    const [recorder, setRecorder] = useState<{
        association: CardSide;
        open: boolean;
    }>();
    const termAudioButtonRef = useRef<HTMLButtonElement>(null);
    const definitionAudioButtonRef = useRef<HTMLButtonElement>(null);

    // Files are stored under a set, so a new one has to be saved first.
    const askToSaveFirst = useCallback(
        (kind: UploadKind) => {
            if (studysetUUID) return false;
            toast.info(
                kind === 'image'
                    ? t('create.saveSetForImages')
                    : t('create.saveSetForAudio'),
                { toastId: `${kind}:saveFirst` }
            );
            return true;
        },
        [studysetUUID, t]
    );

    const pickFile = (association: CardSide, kind: UploadKind) => {
        if (askToSaveFirst(kind)) return;
        const input = (
            association === 'term' ? termFileInputRef : definitionFileInputRef
        ).current;
        if (!input) return;
        // One input for both buttons. Set here, because the picker opens
        // before a render could change it.
        input.accept = kind === 'image' ? IMAGE_ACCEPT : AUDIO_ACCEPT;
        input.click();
    };

    const openRecorder = (association: CardSide) => {
        if (!askToSaveFirst('audio')) setRecorder({ association, open: true });
    };

    const handleRecorderExited = () => {
        // The menu item that opened the dialog is gone, so focus goes here.
        (recorder?.association === 'definition'
            ? definitionAudioButtonRef
            : termAudioButtonRef
        ).current?.focus();
        setRecorder(undefined);
    };

    /** Resolves to whether every file was added. */
    const handleFileUpload = useCallback(
        async (files: File[], association: CardSide, kind: UploadKind) => {
            const count = files.length;
            try {
                await uploadFile(files, association);
                toast.success(
                    kind === 'image'
                        ? t('create.imageUploaded', { count })
                        : t('create.audioUploaded', { count })
                );
                return true;
            } catch (error) {
                const limit = accountLimitMessage(error);
                if (limit) toast.error(t(limit));
                else if (kind === 'image') {
                    toast.error(t('create.imageUploadFailed'));
                } else if (isHttpStatus(error, 415)) {
                    toast.error(t('create.audioRefused'));
                } else toast.error(t('create.audioUploadFailed'));
                return false;
            }
        },
        [uploadFile, t]
    );

    const addFiles = useCallback(
        (files: File[], association: CardSide) => {
            const { accepted, problems } = sortUploads(files);
            if (problems.has('type')) {
                toast.error(t('create.fileTypeUnsupported'));
            }
            if (problems.has('empty')) toast.error(t('create.fileEmpty'));
            if (problems.has('tooLarge')) {
                toast.error(t('create.fileTooLarge'));
            }
            for (const kind of ['image', 'audio'] as const) {
                if (accepted[kind].length === 0) continue;
                if (askToSaveFirst(kind)) return;
                void handleFileUpload(accepted[kind], association, kind);
            }
        },
        [askToSaveFirst, handleFileUpload, t]
    );

    const handleFileChange =
        (association: CardSide) => (e: React.ChangeEvent<HTMLInputElement>) => {
            // Read before clearing the input, which empties the list.
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length > 0) addFiles(files, association);
        };

    // Drag-and-drop state
    const [termDragActive, setTermDragActive] = useState(false);
    const [definitionDragActive, setDefinitionDragActive] = useState(false);

    const handleDrag = useCallback(
        (association: 'term' | 'definition') =>
            (e: DragEvent<HTMLDivElement>) => {
                e.preventDefault();
                e.stopPropagation();
                const setter =
                    association === 'term'
                        ? setTermDragActive
                        : setDefinitionDragActive;
                if (e.type === 'dragenter' || e.type === 'dragover') {
                    setter(true);
                } else if (e.type === 'dragleave') {
                    setter(false);
                }
            },
        []
    );

    const handleDrop = useCallback(
        (association: 'term' | 'definition') =>
            (e: DragEvent<HTMLDivElement>) => {
                e.preventDefault();
                e.stopPropagation();
                const setter =
                    association === 'term'
                        ? setTermDragActive
                        : setDefinitionDragActive;
                setter(false);
                addFiles([...e.dataTransfer.files], association);
            },
        [addFiles]
    );

    const [localTextColor, setLocalTextColor] = useState(textColor);
    const [localBackgroundColor, setLocalBackgroundColor] =
        useState(backgroundColor);

    const [applyTextColor, setApplyTextColor] = useState<boolean>(false);
    const [applyBackgroundColor, setApplyBackgroundColor] =
        useState<boolean>(false);
    const displayBackgroundColor = applyBackgroundColor && localBackgroundColor;
    const displayTextColor = applyTextColor && localTextColor;

    // Filter files by association
    const termFiles = useMemo(
        () => (card.files || []).filter((f) => f.association === 'term'),
        [card.files]
    );
    const definitionFiles = useMemo(
        () => (card.files || []).filter((f) => f.association === 'definition'),
        [card.files]
    );

    // Delete handler with confirmation
    const [deleteConfirmKey, setDeleteConfirmKey] = useState<string | null>(
        null
    );
    const fileToDelete = useMemo(
        () => (card.files || []).find((f) => f.key === deleteConfirmKey),
        [card.files, deleteConfirmKey]
    );

    // The deleted file's own button is gone, and focus with it.
    const focusAfterDelete = useRef<CardFileMetadata>();
    const restoreFocus = () => {
        const deleted = focusAfterDelete.current;
        focusAfterDelete.current = undefined;
        if (!deleted) return;
        const isImage = fileKind(deleted) === 'image';
        const buttonRef =
            deleted.association === 'term'
                ? isImage
                    ? termImageButtonRef
                    : termAudioButtonRef
                : isImage
                  ? definitionImageButtonRef
                  : definitionAudioButtonRef;
        buttonRef.current?.focus();
    };

    const deleteFile = (fileKey: string) => {
        const files = card.files || [];
        focusAfterDelete.current = files.find((f) => f.key === fileKey);
        updateCardValue(
            index,
            'files',
            files.filter((f) => f.key !== fileKey)
        );
    };

    const handleDeleteFile = (fileKey: string) => {
        if (confirmDestructiveActions) {
            setDeleteConfirmKey(fileKey);
        } else {
            deleteFile(fileKey);
            restoreFocus();
        }
    };

    const confirmDeleteFile = () => {
        if (deleteConfirmKey) {
            deleteFile(deleteConfirmKey);
            setDeleteConfirmKey(null);
        }
    };

    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: cardUUID });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    return (
        <NewCard
            ref={setNodeRef}
            style={style}
            raised
            key={cardUUID}
            sx={{
                background: displayBackgroundColor
                    ? localBackgroundColor
                    : undefined,
            }}
        >
            <SimpleFlexContainer
                style={{
                    gap: '0.5rem',
                    padding: '0 1.5rem',
                }}
            >
                <Tooltip title={t('create.dragToReorder')} placement="left">
                    <IconButton
                        {...attributes}
                        {...listeners}
                        sx={{
                            cursor: isDragging ? 'grabbing' : 'grab',
                            padding: '0.25rem',
                        }}
                    >
                        <DragIndicator />
                    </IconButton>
                </Tooltip>
                <div style={{ flex: 1 }}>
                    <NewCardHeader
                        getActionsStack={getActionsStack}
                        setActionsStack={setActionsStack}
                        applyBackgroundColor={applyBackgroundColor}
                        applyTextColor={applyTextColor}
                        getCreatedSetCards={getCreatedSetCards}
                        duplicateKind={duplicateKind}
                        duplicateOfNumber={duplicateOfNumber}
                        index={index}
                        localBackgroundColor={localBackgroundColor}
                        localTextColor={localTextColor}
                        onColorChange={onColorChange}
                        setApplyBackgroundColor={setApplyBackgroundColor}
                        setApplyTextColor={setApplyTextColor}
                        setLocalBackgroundColor={setLocalBackgroundColor}
                        setLocalTextColor={setLocalTextColor}
                        setStateCallback={setStateCallback}
                        updateCardValue={updateCardValue}
                    />
                </div>
            </SimpleFlexContainer>
            <NewCardInputs>
                <NewCardRow>
                    <NewCardTerm
                        onDragEnter={handleDrag('term')}
                        onDragLeave={handleDrag('term')}
                        onDragOver={handleDrag('term')}
                        onDrop={handleDrop('term')}
                        sx={{
                            ...(termDragActive && {
                                outline: '2px dashed',
                                outlineColor: 'primary.main',
                                outlineOffset: '0.25rem',
                                borderRadius: '0.5rem',
                            }),
                        }}
                    >
                        <SimpleFlexContainer
                            style={{
                                gap: '0.5rem',
                                alignItems: 'center',
                                marginBottom: '0.25rem',
                            }}
                        >
                            <NewCardLabel variant="subtitle1" component="p">
                                {t('create.term')}
                            </NewCardLabel>
                            <AddImageButton
                                association="term"
                                buttonRef={termImageButtonRef}
                                cardNumber={index + 1}
                                isSetSaved={studysetUUID !== ''}
                                onSearch={() => openImageSearch('term')}
                                onUpload={() => pickFile('term', 'image')}
                                searchEnabled={imageSearchEnabled}
                            />
                            <AddAudioButton
                                association="term"
                                buttonRef={termAudioButtonRef}
                                cardNumber={index + 1}
                                isSetSaved={studysetUUID !== ''}
                                onRecord={() => openRecorder('term')}
                                onUpload={() => pickFile('term', 'audio')}
                            />
                            <input
                                type="file"
                                ref={termFileInputRef}
                                onChange={handleFileChange('term')}
                                style={{ display: 'none' }}
                            />
                        </SimpleFlexContainer>
                        <NewCardInputField
                            variant="standard"
                            inputProps={{
                                'aria-label': t('create.termLabel', {
                                    number: index + 1,
                                }),
                            }}
                            placeholder={t('create.enterTerm')}
                            onChange={(e) =>
                                updateCardValue(index, 'term', e.target.value)
                            }
                            multiline
                            maxRows={4}
                            value={term}
                            InputProps={{
                                style: {
                                    color: displayTextColor
                                        ? localTextColor
                                        : undefined,
                                },
                            }}
                        />
                        {termFiles.length > 0 && (
                            <ImagePreviewGrid>
                                {termFiles.map((file) => {
                                    const Preview =
                                        fileKind(file) === 'image'
                                            ? ImagePreview
                                            : FilePreview;
                                    return (
                                        <Preview
                                            key={file.key}
                                            file={file}
                                            onDelete={handleDeleteFile}
                                        />
                                    );
                                })}
                            </ImagePreviewGrid>
                        )}
                    </NewCardTerm>
                    <NewCardDefinition
                        onDragEnter={handleDrag('definition')}
                        onDragLeave={handleDrag('definition')}
                        onDragOver={handleDrag('definition')}
                        onDrop={handleDrop('definition')}
                        sx={{
                            ...(definitionDragActive && {
                                outline: '2px dashed',
                                outlineColor: 'primary.main',
                                outlineOffset: '0.25rem',
                                borderRadius: '0.5rem',
                            }),
                        }}
                    >
                        <SimpleFlexContainer
                            style={{
                                gap: '0.5rem',
                                alignItems: 'center',
                                marginBottom: '0.25rem',
                            }}
                        >
                            <NewCardLabel variant="subtitle1" component="p">
                                {t('create.definition')}
                            </NewCardLabel>
                            <AddImageButton
                                association="definition"
                                buttonRef={definitionImageButtonRef}
                                cardNumber={index + 1}
                                isSetSaved={studysetUUID !== ''}
                                onSearch={() => openImageSearch('definition')}
                                onUpload={() => pickFile('definition', 'image')}
                                searchEnabled={imageSearchEnabled}
                            />
                            <AddAudioButton
                                association="definition"
                                buttonRef={definitionAudioButtonRef}
                                cardNumber={index + 1}
                                isSetSaved={studysetUUID !== ''}
                                onRecord={() => openRecorder('definition')}
                                onUpload={() => pickFile('definition', 'audio')}
                            />
                            <input
                                type="file"
                                ref={definitionFileInputRef}
                                onChange={handleFileChange('definition')}
                                style={{ display: 'none' }}
                            />
                        </SimpleFlexContainer>
                        <NewCardInputField
                            variant="standard"
                            inputProps={{
                                'aria-label': t('create.definitionLabel', {
                                    number: index + 1,
                                }),
                            }}
                            placeholder={t('create.enterDefinition')}
                            onChange={(e) =>
                                updateCardValue(
                                    index,
                                    'definition',
                                    e.target.value
                                )
                            }
                            multiline
                            maxRows={4}
                            value={definition}
                            InputProps={{
                                style: {
                                    color: displayTextColor
                                        ? localTextColor
                                        : undefined,
                                },
                            }}
                        />
                        {definitionFiles.length > 0 && (
                            <ImagePreviewGrid>
                                {definitionFiles.map((file) => {
                                    const Preview =
                                        fileKind(file) === 'image'
                                            ? ImagePreview
                                            : FilePreview;
                                    return (
                                        <Preview
                                            key={file.key}
                                            file={file}
                                            onDelete={handleDeleteFile}
                                        />
                                    );
                                })}
                            </ImagePreviewGrid>
                        )}
                    </NewCardDefinition>
                </NewCardRow>
                <BottomActions>
                    {!isLast && (
                        <AddCardBelowButton
                            onClick={() =>
                                addCard({
                                    actionsStack: getActionsStack(),
                                    createdSetCards: getCreatedSetCards(),
                                    index,
                                    setStateCallback,
                                    setActionsStack,
                                })
                            }
                            title={t('create.addCardBelow')}
                        >
                            <Add fontSize="medium" />
                        </AddCardBelowButton>
                    )}
                </BottomActions>
            </NewCardInputs>

            {imageSearch && (
                <ImageSearchDialog
                    association={imageSearch.association}
                    cardUUID={cardUUID}
                    importIds={importIds.current}
                    initialSearch={term}
                    onClose={() =>
                        setImageSearch({ ...imageSearch, open: false })
                    }
                    onExited={handleImageSearchExited}
                    onImageAdded={onFileUploaded}
                    open={imageSearch.open}
                    studysetUUID={studysetUUID}
                />
            )}

            {recorder && (
                <RecordDialog
                    association={recorder.association}
                    open={recorder.open}
                    onAdd={(file) =>
                        handleFileUpload([file], recorder.association, 'audio')
                    }
                    onClose={() => setRecorder({ ...recorder, open: false })}
                    onExited={handleRecorderExited}
                />
            )}

            {/* Delete file confirmation dialog */}
            <Dialog
                open={Boolean(deleteConfirmKey)}
                onClose={() => setDeleteConfirmKey(null)}
                TransitionProps={{ onExited: restoreFocus }}
            >
                <DialogTitle>{t('create.deleteFileTitle')}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t('create.deleteFileMessage', {
                            name: fileToDelete?.name ?? '',
                        })}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDeleteConfirmKey(null)}>
                        {t('buttons.cancel')}
                    </Button>
                    <Button
                        onClick={confirmDeleteFile}
                        color="error"
                        variant="contained"
                    >
                        {t('buttons.delete')}
                    </Button>
                </DialogActions>
            </Dialog>
        </NewCard>
    );
};

export default memo(NewCardInput);
