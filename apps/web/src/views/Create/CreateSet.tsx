import ScrollToTopFab from 'components/ScrollToTopFab/ScrollToTopFab';
import useBrowserTitle from 'hooks/useBrowserTitle';
import {
    ChangeEvent,
    useCallback,
    useDeferredValue,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
    useCreateStudyset,
    useGetStudyset,
    useUpdateStudyset,
} from 'state/api/studysetsAPI';
import { useGetUser } from 'state/api/usersAPI';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import CreateSetHeader from './CreateSetHeader';
import { AddCardButton, AddCardIcon, CreateSetPage } from './CreateSetStyles';
import ImportCardsModal from './ImportCardsModal/ImportCardsModal';
import NewCardInput from './NewCardInput/NewCardInput';
import SetModificationButtons from './SetModificationButtons';
import { Virtuoso } from 'react-virtuoso';
import { EMPTY_CARD } from 'shared/constants';
import {
    addCard,
    generateEmptyCards,
    sameIds,
} from 'shared/utilities/createUtils';
import { findEditorDuplicates } from 'shared/utilities/duplicateCards';
import { Create } from '@mui/icons-material';
import NamedColorsDialog from 'components/NamedColorsDialog/NamedColorsDialog';
import { Card, Studyset } from 'shared/types';
import { SimpleFlexContainer, SpacedFlexContainer } from 'styles/AppStyles';
import { Button, SelectChangeEvent, Tooltip, Typography } from '@mui/material';
import { useGlobalStore } from 'state/stores/global';
import { useCreateSetStore } from 'state/stores/createSet';
import {
    DndContext,
    closestCenter,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    DragEndEvent,
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useTranslation } from 'react-i18next';
import { randomUUID } from 'shared/utilities/uuid';

// A constant, not an inline object: new sensor options on every render make
// dnd-kit hand every sortable card a new context, which re-renders them all.
const KEYBOARD_SENSOR_OPTIONS = {
    coordinateGetter: sortableKeyboardCoordinates,
};

type Props = {};
const CreateSet = (props: Props) => {
    /* Hooks / Redux */
    const { id: studysetUUID } = useParams();
    const navigate = useNavigate();
    const { t } = useTranslation();

    const { namedColorsDialogProps } = useGlobalStore();
    const { advancedSectionProps, setAdvancedSectionProps } =
        useCreateSetStore();

    const { data: userData = DEFAULT_USER_RESPONSE } = useGetUser();
    const { username = '', userUUID = '' } = userData.user ?? {};
    const { blankCardsCount, expanded } = advancedSectionProps;

    const {
        data: studysetResponse,
        isLoading: isStudySetLoading,
        isSuccess: isStudySetSuccess,
        isError: isStudySetError,
    } = useGetStudyset(
        { studysetUUID: studysetUUID ?? '' },
        // /create has no :id — don't fire the fetch at all rather than send
        // studysetUUID: '' (the API 404s on that, which would put /create in
        // an error state for nothing). A refetch on focus or reconnect that
        // brings back a changed set (an upload attaches its file server-side)
        // would re-seed the editor and drop unsaved edits; mount still
        // fetches when the set is stale.
        {
            enabled: !!studysetUUID,
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
        }
    );
    const selectedStudyset = studysetResponse?.studyset ?? ({} as Studyset);

    const { mutate: createStudyset } = useCreateStudyset('blank');
    const [newStudysetUUID] = useState(randomUUID);
    const { mutate: updateStudyset } = useUpdateStudyset({
        errorToast: 'create.errorUpdate',
        optimistic: false,
    });

    /* Local State */
    const [title, setTitle] = useState<string>('');
    const [description, setDescription] = useState<string>('');
    const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
    const [createdSetCards, setCreatedSetCards] = useState<Card[]>([
        { ...EMPTY_CARD, cardUUID: randomUUID() },
    ]);
    const [actionsStack, setActionsStack] = useState<any[]>([]);

    const mainButtonDisabled = useMemo(() => !title, [title]);

    /* User Input Error Checking */
    const [showErrorText, setShowErrorText] = useState({
        titleInput: false,
        descInput: false,
    });

    const [showImportModal, setShowImportModal] = useState<boolean>(false);

    useBrowserTitle('Edit');

    /* #region Drag and Drop */
    const sensors = useSensors(
        useSensor(PointerSensor),
        useSensor(KeyboardSensor, KEYBOARD_SENSOR_OPTIONS)
    );

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        const { active, over } = event;

        if (over && active.id !== over.id) {
            setCreatedSetCards((items) => {
                const oldIndex = items.findIndex(
                    (item) => item.cardUUID === active.id
                );
                const newIndex = items.findIndex(
                    (item) => item.cardUUID === over.id
                );

                return arrayMove(items, oldIndex, newIndex);
            });
        }
    }, []);
    // #endregion

    /* ==== Actions Stack ==== */
    const handleUndoAction = useCallback(() => {
        const newActionsStack = [...actionsStack];
        const lastAction = newActionsStack.pop();
        if (!lastAction) {
            return newActionsStack;
        }
        const { undoCallback } = lastAction;
        undoCallback(createdSetCards, setCreatedSetCards);

        return newActionsStack;
    }, [createdSetCards, actionsStack]);

    /* */
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.ctrlKey && event.altKey && event.key === 'z') {
                handleUndoAction();
            }
        };

        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [handleUndoAction]);

    /* Loading values for editing a studyset */
    useEffect(() => {
        if (isStudySetSuccess && selectedStudyset) {
            const { cards, description, labels, title } = selectedStudyset;
            setCreatedSetCards(cards);
            setDescription(description);
            setSelectedLabels(labels || []);
            setTitle(title);
        }
    }, [selectedStudyset]);

    /**
     * Update studyset with new changes
     */
    const saveChanges = () => {
        // The set page announces the save, so there's no success toast (#555).
        const openSaved = (uuid: string) =>
            void navigate(`/view/${uuid}`, { state: { saved: true } });

        // /create has no set yet: the first save creates it (#554). The id is
        // fixed for this editor, so a retry after a failure writes the same
        // set instead of making a second one.
        if (!studysetUUID) {
            createStudyset(
                {
                    studysetUUID: newStudysetUUID,
                    cards: createdSetCards,
                    title,
                    description,
                    labels: selectedLabels,
                },
                {
                    onSuccess: () => openSaved(newStudysetUUID),
                    onError: (error) => {
                        console.error('Error creating studyset:', error);
                        toast.error(t('errors.createFailed'), {
                            position: toast.POSITION.BOTTOM_LEFT,
                        });
                    },
                }
            );
            return;
        }

        const updatedStudyset: Studyset = {
            ...selectedStudyset,
            cards: createdSetCards,
            title,
            description,
            labels: selectedLabels,
        };

        updateStudyset(
            { studysetUUID, updates: updatedStudyset },
            { onSuccess: () => openSaved(studysetUUID) }
        );
    };

    /**
     * Update a given card input's value in the array storing the cards.
     * Stable across renders (functional update) and copies only the edited
     * card, so the memoized card inputs that did not change can skip rendering.
     */
    const updateCardValue = useCallback(
        (index: number, property: string, value: any) => {
            setCreatedSetCards((cards) => {
                const existingCard = cards[index];
                if (!existingCard) return cards;
                const newCreatedSetCards = [...cards];
                newCreatedSetCards[index] = {
                    ...existingCard,
                    [property]: value,
                };
                return newCreatedSetCards;
            });
        },
        []
    );

    const onColorChange = useCallback(
        (event: any, property: string, index: number) => {
            updateCardValue(index, property, event.hex);
        },
        [updateCardValue]
    );

    /* The card actions read the latest cards and undo stack when clicked, so
       the card inputs get these stable getters instead of the arrays. */
    const createdSetCardsRef = useRef(createdSetCards);
    createdSetCardsRef.current = createdSetCards;
    const actionsStackRef = useRef(actionsStack);
    actionsStackRef.current = actionsStack;
    const getCreatedSetCards = useCallback(
        () => createdSetCardsRef.current,
        []
    );
    const getActionsStack = useCallback(() => actionsStackRef.current, []);

    // Deferred so typing stays responsive on large sets; hints are keyed by
    // cardUUID and numbered from the current array at render time, so a drag
    // or delete never points a stale hint at the wrong card.
    const deferredCards = useDeferredValue(createdSetCards);
    const duplicateHints = useMemo(
        () => findEditorDuplicates(deferredCards),
        [deferredCards]
    );

    /**
     * Render the JSX for all the card inputs.
     * Re-computed when the "createdSetCards" array changes; every prop except
     * "card" (and "isLast" for the last two cards) is stable, so only the
     * edited card re-renders.
     */
    const cardInputs = useMemo(() => {
        const lastIndex = createdSetCards.length - 1;
        const positions = new Map(
            createdSetCards.map((card, index) => [card.cardUUID, index])
        );
        return createdSetCards.map((card, index) => {
            const hint = duplicateHints.get(card.cardUUID);
            const matchPosition = hint && positions.get(hint.matchUUID);
            const hasHint = hint !== undefined && matchPosition !== undefined;
            return (
                <NewCardInput
                    key={card.cardUUID}
                    card={card}
                    duplicateKind={hasHint ? hint.kind : undefined}
                    duplicateOfNumber={hasHint ? matchPosition + 1 : undefined}
                    getActionsStack={getActionsStack}
                    getCreatedSetCards={getCreatedSetCards}
                    index={index}
                    isLast={index === lastIndex}
                    onColorChange={onColorChange}
                    setActionsStack={setActionsStack}
                    setCreatedSetCards={setCreatedSetCards}
                    updateCardValue={updateCardValue}
                />
            );
        });
    }, [
        createdSetCards,
        duplicateHints,
        getActionsStack,
        getCreatedSetCards,
        onColorChange,
        updateCardValue,
    ]);

    /* The sortable ids only change when cards are added, removed or moved, not
       on every keystroke, so the sortable context does not re-render every card. */
    const sortableIdsRef = useRef<string[]>([]);
    const nextSortableIds = createdSetCards.map((card) => card.cardUUID);
    if (!sameIds(sortableIdsRef.current, nextSortableIds)) {
        sortableIdsRef.current = nextSortableIds;
    }
    const sortableIds = sortableIdsRef.current;

    /* Create Set Inputs */
    const onTitleChange = (e: ChangeEvent<HTMLInputElement>) => {
        setTitle(e.target.value);
    };

    const onDescriptionChange = (e: ChangeEvent<HTMLInputElement>) => {
        setDescription(e.target.value);
    };

    const onLabelsChange = (newLabels: string[]) => {
        setSelectedLabels(newLabels);
    };

    const handleAddCard = () => {
        addCard({
            createdSetCards,
            setStateCallback: setCreatedSetCards,
            actionsStack,
            setActionsStack,
        });
    };

    const handleImportCards = (importedCards: Card[]) => {
        // A JSON import keeps the source cards' UUIDs, so re-importing an
        // export would give two cards the same React/dnd key. Progress and
        // notes are keyed by the old set's UUIDs and shouldn't carry over.
        setCreatedSetCards([
            ...createdSetCards,
            ...importedCards.map((card) => ({
                ...card,
                cardUUID: randomUUID(),
            })),
        ]);
    };

    /* Advanced Section Functions */

    const onBlankInputsSubmit = () => {
        setCreatedSetCards([
            ...createdSetCards,
            ...generateEmptyCards(blankCardsCount),
        ]);
        /* Clear the blank cards count input */
        setAdvancedSectionProps({
            blankCardsCount: 0,
            expanded,
        });
    };

    const handleClearEmptyCards = () => {
        const nonEmptyCards = createdSetCards.filter(
            (card) => card.term?.trim() || card.definition?.trim()
        );
        if (nonEmptyCards.length === createdSetCards.length) {
            toast.info(t('create.noEmptyCards'), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
            return;
        }
        setCreatedSetCards(nonEmptyCards);
        toast.success(
            t('create.clearedEmptyCards', {
                count: createdSetCards.length - nonEmptyCards.length,
            }),
            {
                position: toast.POSITION.BOTTOM_LEFT,
            }
        );
    };

    const handleReverseAllCards = () => {
        const reversedCards = createdSetCards.map((card) => ({
            ...card,
            term: card.definition,
            definition: card.term,
        }));
        setCreatedSetCards(reversedCards);
        toast.success(t('create.reversedAllCards'), {
            position: toast.POSITION.BOTTOM_LEFT,
        });
    };

    const headerProps = {
        advancedSectionProps: {
            onBlankInputsSubmit,
            onClearEmptyCards: handleClearEmptyCards,
            onReverseAllCards: handleReverseAllCards,
            cardsCount: createdSetCards.length,
        },
        saveChanges,
        description,
        labels: selectedLabels,
        onDescriptionChange,
        onLabelsChange,
        onTitleChange,
        title,
        mainButtonDisabled,
    };

    return (
        <>
            <CreateSetPage className="create-set-page">
                <CreateSetHeader {...headerProps} />
                <SpacedFlexContainer>
                    <SimpleFlexContainer style={{ gap: '0.5rem' }}>
                        <Typography variant="h6">
                            {t('create.cardCount', {
                                count: createdSetCards.length ?? 0,
                            })}
                        </Typography>
                    </SimpleFlexContainer>
                    <SetModificationButtons
                        studysetCards={createdSetCards}
                        setCardsCallback={setCreatedSetCards}
                        setShowImportModal={setShowImportModal}
                    />
                </SpacedFlexContainer>
                {/* TODO: Virtual Scroll */}
                <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                >
                    <SortableContext
                        items={sortableIds}
                        strategy={verticalListSortingStrategy}
                    >
                        {cardInputs}
                    </SortableContext>
                </DndContext>
                <AddCardButton variant="contained" onClick={handleAddCard}>
                    <AddCardIcon />
                    {t('create.addCard')}
                </AddCardButton>
                <Button
                    variant="contained"
                    onClick={saveChanges}
                    size="large"
                    disabled={mainButtonDisabled}
                    startIcon={<Create />}
                    sx={{
                        display: 'flex',
                        marginLeft: 'auto',
                        alignSelf: 'flex-end',
                    }}
                >
                    {t('create.saveChanges')}
                </Button>
            </CreateSetPage>
            {showImportModal && (
                <ImportCardsModal
                    setShowImportModal={setShowImportModal}
                    onImportCards={handleImportCards}
                    existingCards={createdSetCards}
                />
            )}
            {namedColorsDialogProps.open && <NamedColorsDialog />}
            <ScrollToTopFab />
        </>
    );
};

export default CreateSet;
