import { Add, DragIndicator } from '@mui/icons-material';
import FileUpload from 'components/FileUpload/FileUpload';
import type { Card, CardFileMetadata, TODO, UUID } from 'shared/types';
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
import AddImageButton from './AddImageButton';
import ImagePreview from './ImagePreview';
import ImageSearchDialog from './ImageSearchDialog';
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
import { useImageSearchEnabled } from 'state/api/imagesAPI';
import { useGetUser } from 'state/api/usersAPI';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';

// What the server stores as an image (apps/server/src/files/sniff.ts).
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const IMAGE_ACCEPT = IMAGE_TYPES.join(',');
const UPLOADABLE_TYPES = [...IMAGE_TYPES, 'image/jpg', 'image/pjpeg'];
// Browsers report no type for a file the system doesn't know.
const isImage = ({ type, name }: File) =>
    type
        ? UPLOADABLE_TYPES.includes(type)
        : /\.(png|jpe?g|gif|webp)$/i.test(name);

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

    // Images are stored under a set, so a new one has to be saved first.
    const askToSaveFirst = useCallback(() => {
        if (studysetUUID) return false;
        toast.info(t('create.saveSetForImages'), {
            toastId: 'images:saveFirst',
        });
        return true;
    }, [studysetUUID, t]);

    const handleTermFileClick = () => {
        if (askToSaveFirst()) return;
        termFileInputRef.current?.click();
    };

    const handleDefinitionFileClick = () => {
        if (askToSaveFirst()) return;
        definitionFileInputRef.current?.click();
    };

    const handleFileUpload = useCallback(
        async (files: File[], association: 'term' | 'definition') => {
            try {
                await uploadFile(files, association);
                toast.success(
                    t('create.imageUploaded', { count: files.length })
                );
            } catch (error) {
                toast.error(
                    t(accountLimitMessage(error) ?? 'create.imageUploadFailed')
                );
            }
        },
        [uploadFile, t]
    );

    // `accept` is only a hint and a drop ignores it, so files are checked here.
    const addImages = useCallback(
        (files: File[], association: 'term' | 'definition') => {
            const images = files.filter(isImage);
            if (images.length < files.length) {
                toast.error(t('create.imageTypeUnsupported'));
            }
            const filled = images.filter((f) => f.size > 0);
            if (filled.length < images.length) {
                toast.error(t('create.imageEmpty'));
            }
            if (filled.length > 0 && !askToSaveFirst()) {
                handleFileUpload(filled, association);
            }
        },
        [askToSaveFirst, handleFileUpload, t]
    );

    const handleTermFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            addImages([...e.target.files], 'term');
            e.target.value = '';
        }
    };

    const handleDefinitionFileChange = (
        e: React.ChangeEvent<HTMLInputElement>
    ) => {
        if (e.target.files && e.target.files.length > 0) {
            addImages([...e.target.files], 'definition');
            e.target.value = '';
        }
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
                addImages([...e.dataTransfer.files], association);
            },
        [addImages]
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

    const handleDeleteFile = (fileKey: string) => {
        if (confirmDestructiveActions) {
            setDeleteConfirmKey(fileKey);
        } else {
            const updatedFiles = (card.files || []).filter(
                (f) => f.key !== fileKey
            );
            updateCardValue(index, 'files', updatedFiles);
        }
    };

    const confirmDeleteFile = () => {
        if (deleteConfirmKey) {
            const updatedFiles = (card.files || []).filter(
                (f) => f.key !== deleteConfirmKey
            );
            updateCardValue(index, 'files', updatedFiles);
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
                                onUpload={handleTermFileClick}
                                searchEnabled={imageSearchEnabled}
                            />
                            <input
                                type="file"
                                ref={termFileInputRef}
                                onChange={handleTermFileChange}
                                accept={IMAGE_ACCEPT}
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
                                {termFiles.map((file) => (
                                    <ImagePreview
                                        key={file.key}
                                        file={file}
                                        onDelete={handleDeleteFile}
                                    />
                                ))}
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
                                onUpload={handleDefinitionFileClick}
                                searchEnabled={imageSearchEnabled}
                            />
                            <input
                                type="file"
                                ref={definitionFileInputRef}
                                onChange={handleDefinitionFileChange}
                                accept={IMAGE_ACCEPT}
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
                                {definitionFiles.map((file) => (
                                    <ImagePreview
                                        key={file.key}
                                        file={file}
                                        onDelete={handleDeleteFile}
                                    />
                                ))}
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

            {/* Delete image confirmation dialog */}
            <Dialog
                open={Boolean(deleteConfirmKey)}
                onClose={() => setDeleteConfirmKey(null)}
            >
                <DialogTitle>{t('create.deleteImageTitle')}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t('create.deleteImageMessage', {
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
