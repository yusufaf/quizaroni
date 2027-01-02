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
    useId,
    useLayoutEffect,
    useMemo,
    useState,
    useRef,
    useCallback,
} from 'react';
import AddAudioButton from './AddAudioButton';
import AddImageButton from './AddImageButton';
import FilePreview from './FilePreview';
import GrowingTextarea from './GrowingTextarea';
import ImagePreview from './ImagePreview';
import ImageSearchDialog from './ImageSearchDialog';
import InsertEquationButton from './InsertEquationButton';
import MathPreview from './MathPreview';
import RecordDialog from './RecordDialog';
import { useInsertEquation } from './useInsertEquation';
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
    NewCardFieldHeader,
    NewCardInputField,
    NewCardInputs,
    NewCardLabel,
    NewCardRow,
    NewCardTerm,
} from '../CreateSetStyles';
import useFileUpload from 'hooks/useFileUpload';
import NewCardHeader from './NewCardHeader';
import {
    CardNumberContext,
    CardNumberText,
    DuplicateContext,
} from './cardNumber';
import {
    HANDLE_ATTRIBUTES,
    HANDLE_POPPER_PROPS,
    type SortSlot,
} from '../CardSorting';
import { learnHeights } from '../cardHeights';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import {
    addCard,
    addFileToCard,
    cardIndex,
    type CardPlace,
} from 'shared/utilities/createUtils';
import { fileKind } from 'shared/utilities/cardFiles';
import { DuplicateKind } from 'shared/utilities/duplicateCards';
import { useParams } from 'react-router-dom';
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

// The element drag and drop moves. The browser skips drawing it while it is off
// screen, but it stays on the page for find-in-page, Tab and screen readers.
const CardSlot = styled('div')({
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 14rem',
    // It also clips, so leave room for the card's shadow and for the button on
    // its bottom edge. That room overlaps the card above, so it takes no clicks.
    padding: '0.75rem 1rem 1.75rem',
    margin: '-0.75rem -1rem -1.75rem',
    pointerEvents: 'none',
    '& > *': { pointerEvents: 'auto' },
    '@media print': { contentVisibility: 'visible' },
    // Every card is its own layer, so without this later ones cover it.
    '&[data-dragging]': { opacity: 0.5, zIndex: 1 },
});

const ImagePreviewGrid = styled('div')({
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.75rem',
    marginTop: '0.75rem',
});

type Props = {
    card: Card;
    /** Whether deleting a file asks first. */
    confirmsDeletes: () => boolean;
    /** Read at click time, so the card input does not re-render on every edit. */
    getActionsStack: () => TODO[];
    getCreatedSetCards: () => Card[];
    duplicateKind?: DuplicateKind;
    duplicateOfNumber?: number;
    imageSearchEnabled: boolean;
    index: number;
    isLast: boolean;
    onColorChange: (event: any, property: string, place: CardPlace) => void;
    /** The server already added this upload to the stored card. */
    onFileAttached: (cardUUID: UUID, file: CardFileMetadata) => void;
    /** Returns the callback to run when this upload succeeds or fails. */
    onUploadStart: (cardUUID: UUID) => () => void;
    setActionsStack: Dispatch<SetStateAction<TODO[]>>;
    setCreatedSetCards: Dispatch<SetStateAction<Card[]>>;
    slot: SortSlot;
    updateCardValue: (place: CardPlace, property: string, value: any) => void;
};

/**
 * Everything in a card. Its number and its duplicate hint come from context,
 * so a change to them doesn't render the rest.
 */
const CardBody = memo(function CardBody({
    card,
    confirmsDeletes,
    getActionsStack,
    getCreatedSetCards,
    imageSearchEnabled,
    isLast,
    onColorChange,
    onFileAttached,
    onUploadStart,
    setActionsStack,
    setCreatedSetCards,
    slot,
    updateCardValue,
}: Omit<Props, 'index' | 'duplicateKind' | 'duplicateOfNumber'>) {
    const { t } = useTranslation();
    const {
        cardUUID,
        term,
        definition,
        backgroundColor = '',
        textColor = '',
    } = card;

    const cardRef = useRef(card);
    cardRef.current = card;
    const getPlace = useCallback(
        () => ({ card: cardRef.current, at: slot.at }),
        [slot]
    );
    const setHandle = useCallback(
        (node: HTMLElement | null) => {
            slot.handle = node;
        },
        [slot]
    );

    const { id: studysetUUID = '' } = useParams();
    const termLabelId = useId();
    const definitionLabelId = useId();

    const setStateCallback = setCreatedSetCards;

    const termEquation = useInsertEquation(term, (value) =>
        updateCardValue(getPlace(), 'term', value)
    );
    const definitionEquation = useInsertEquation(definition, (value) =>
        updateCardValue(getPlace(), 'definition', value)
    );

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

    const termImageButtonRef = useRef<HTMLButtonElement>(null);
    const definitionImageButtonRef = useRef<HTMLButtonElement>(null);
    const [imageSearch, setImageSearch] = useState<{
        association: 'term' | 'definition';
        open: boolean;
    }>();

    // Kept while the dialog is closed, so a repeated choice is stored once.
    const importIds = useRef(new Map<string, UUID>());

    const openImageSearch = useCallback(
        (association: CardSide) => setImageSearch({ association, open: true }),
        []
    );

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

    const pickFile = useCallback(
        (association: CardSide, kind: UploadKind) => {
            if (askToSaveFirst(kind)) return;
            const input = (
                association === 'term'
                    ? termFileInputRef
                    : definitionFileInputRef
            ).current;
            if (!input) return;
            // One input for both buttons. Set here, because the picker opens
            // before a render could change it.
            input.accept = kind === 'image' ? IMAGE_ACCEPT : AUDIO_ACCEPT;
            input.click();
        },
        [askToSaveFirst]
    );

    const openRecorder = useCallback(
        (association: CardSide) => {
            if (!askToSaveFirst('audio'))
                setRecorder({ association, open: true });
        },
        [askToSaveFirst]
    );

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
            const finishUpload = onUploadStart(cardUUID);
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
            } finally {
                finishUpload();
            }
        },
        [cardUUID, onUploadStart, uploadFile, t]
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

    const [applyTextColor, setApplyTextColor] = useState<boolean>(false);
    const [applyBackgroundColor, setApplyBackgroundColor] =
        useState<boolean>(false);
    const displayBackgroundColor = applyBackgroundColor && backgroundColor;
    const displayTextColor = applyTextColor && textColor;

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
    const [deleteConfirm, setDeleteConfirm] = useState<{
        file: CardFileMetadata;
        open: boolean;
    }>();
    const closeDeleteConfirm = () =>
        setDeleteConfirm((confirm) => confirm && { ...confirm, open: false });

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

    const addCardBelow = () => {
        const createdSetCards = getCreatedSetCards();
        const index = cardIndex(createdSetCards, getPlace());
        if (index < 0) return;
        addCard({
            actionsStack: getActionsStack(),
            createdSetCards,
            index,
            setStateCallback,
            setActionsStack,
        });
    };

    const deleteFile = (fileKey: string) => {
        const files = card.files || [];
        focusAfterDelete.current = files.find((f) => f.key === fileKey);
        updateCardValue(
            getPlace(),
            'files',
            files.filter((f) => f.key !== fileKey)
        );
    };

    const handleDeleteFile = (fileKey: string) => {
        if (confirmsDeletes()) {
            const file = card.files?.find((f) => f.key === fileKey);
            if (file) setDeleteConfirm({ file, open: true });
        } else {
            deleteFile(fileKey);
            restoreFocus();
        }
    };

    const confirmDeleteFile = () => {
        if (!deleteConfirm?.open) return;
        deleteFile(deleteConfirm.file.key);
        closeDeleteConfirm();
    };

    const handleDeleteConfirmExited = () => {
        restoreFocus();
        setDeleteConfirm(undefined);
    };

    return (
        <NewCard
            raised
            sx={{
                background: displayBackgroundColor || undefined,
            }}
        >
            <SimpleFlexContainer
                style={{
                    gap: '0.5rem',
                    padding: '0 1.5rem',
                }}
            >
                <Tooltip
                    title={t('create.dragToReorder')}
                    placement="left"
                    PopperProps={HANDLE_POPPER_PROPS}
                >
                    <IconButton
                        ref={setHandle}
                        {...HANDLE_ATTRIBUTES}
                        onPointerDown={(e) =>
                            slot.listeners?.onPointerDown?.(e)
                        }
                        onKeyDown={(e) => slot.listeners?.onKeyDown?.(e)}
                        sx={{
                            cursor: 'grab',
                            '&[aria-pressed]': { cursor: 'grabbing' },
                            padding: '0.25rem',
                            marginLeft: '-0.5rem',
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
                        getPlace={getPlace}
                        backgroundColor={backgroundColor}
                        textColor={textColor}
                        onColorChange={onColorChange}
                        setApplyBackgroundColor={setApplyBackgroundColor}
                        setApplyTextColor={setApplyTextColor}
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
                        <NewCardFieldHeader>
                            <NewCardLabel variant="subtitle1" component="p">
                                {t('create.term')}
                            </NewCardLabel>
                            <AddImageButton
                                association="term"
                                buttonRef={termImageButtonRef}
                                isSetSaved={studysetUUID !== ''}
                                onSearch={openImageSearch}
                                onUpload={pickFile}
                                searchEnabled={imageSearchEnabled}
                            />
                            <AddAudioButton
                                association="term"
                                buttonRef={termAudioButtonRef}
                                isSetSaved={studysetUUID !== ''}
                                onRecord={openRecorder}
                                onUpload={pickFile}
                            />
                            <InsertEquationButton
                                association="term"
                                onInsert={termEquation.insert}
                            />
                            <span id={termLabelId} hidden>
                                <CardNumberText>
                                    {(number) =>
                                        t('create.termLabel', { number })
                                    }
                                </CardNumberText>
                            </span>
                            <input
                                type="file"
                                ref={termFileInputRef}
                                onChange={handleFileChange('term')}
                                style={{ display: 'none' }}
                            />
                        </NewCardFieldHeader>
                        <NewCardInputField
                            variant="standard"
                            inputProps={{
                                'aria-labelledby': termLabelId,
                            }}
                            placeholder={t('create.enterTerm')}
                            onChange={(e) =>
                                updateCardValue(
                                    getPlace(),
                                    'term',
                                    e.target.value
                                )
                            }
                            multiline
                            value={term}
                            inputRef={termEquation.fieldRef}
                            onFocus={termEquation.onFocus}
                            InputProps={{
                                inputComponent: GrowingTextarea,
                                style: {
                                    color: displayTextColor || undefined,
                                },
                            }}
                        />
                        <MathPreview
                            text={term}
                            color={displayTextColor || undefined}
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
                        <NewCardFieldHeader>
                            <NewCardLabel variant="subtitle1" component="p">
                                {t('create.definition')}
                            </NewCardLabel>
                            <AddImageButton
                                association="definition"
                                buttonRef={definitionImageButtonRef}
                                isSetSaved={studysetUUID !== ''}
                                onSearch={openImageSearch}
                                onUpload={pickFile}
                                searchEnabled={imageSearchEnabled}
                            />
                            <AddAudioButton
                                association="definition"
                                buttonRef={definitionAudioButtonRef}
                                isSetSaved={studysetUUID !== ''}
                                onRecord={openRecorder}
                                onUpload={pickFile}
                            />
                            <InsertEquationButton
                                association="definition"
                                onInsert={definitionEquation.insert}
                            />
                            <span id={definitionLabelId} hidden>
                                <CardNumberText>
                                    {(number) =>
                                        t('create.definitionLabel', { number })
                                    }
                                </CardNumberText>
                            </span>
                            <input
                                type="file"
                                ref={definitionFileInputRef}
                                onChange={handleFileChange('definition')}
                                style={{ display: 'none' }}
                            />
                        </NewCardFieldHeader>
                        <NewCardInputField
                            variant="standard"
                            inputProps={{
                                'aria-labelledby': definitionLabelId,
                            }}
                            placeholder={t('create.enterDefinition')}
                            onChange={(e) =>
                                updateCardValue(
                                    getPlace(),
                                    'definition',
                                    e.target.value
                                )
                            }
                            multiline
                            value={definition}
                            inputRef={definitionEquation.fieldRef}
                            onFocus={definitionEquation.onFocus}
                            InputProps={{
                                inputComponent: GrowingTextarea,
                                style: {
                                    color: displayTextColor || undefined,
                                },
                            }}
                        />
                        <MathPreview
                            text={definition}
                            color={displayTextColor || undefined}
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
                            onClick={addCardBelow}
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
                    onUploadStart={onUploadStart}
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
            {deleteConfirm && (
                <Dialog
                    open={deleteConfirm.open}
                    onClose={closeDeleteConfirm}
                    TransitionProps={{ onExited: handleDeleteConfirmExited }}
                >
                    <DialogTitle>{t('create.deleteFileTitle')}</DialogTitle>
                    <DialogContent>
                        <DialogContentText>
                            {t('create.deleteFileMessage', {
                                name: deleteConfirm.file.name,
                            })}
                        </DialogContentText>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={closeDeleteConfirm}>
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
            )}
        </NewCard>
    );
});

/** One card of the editor, in the element that drag and drop moves. */
const NewCardInput = ({
    duplicateKind: kind,
    duplicateOfNumber: number,
    index,
    ...body
}: Props) => {
    const { slot } = body;
    const setCard = useCallback(
        (node: HTMLElement | null) => {
            slot.card = node;
        },
        [slot]
    );
    useLayoutEffect(
        () => (slot.card ? learnHeights([slot.card]) : undefined),
        [slot]
    );
    const hint = useMemo(
        () => (kind && number !== undefined ? { kind, number } : undefined),
        [kind, number]
    );
    return (
        <CardSlot ref={setCard}>
            <CardNumberContext.Provider value={index + 1}>
                <DuplicateContext.Provider value={hint}>
                    <CardBody {...body} />
                </DuplicateContext.Provider>
            </CardNumberContext.Provider>
        </CardSlot>
    );
};

export default memo(NewCardInput);
