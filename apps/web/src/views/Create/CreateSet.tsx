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
import { isHttpStatus } from 'state/api/apiClient';
import {
    StudysetConflictError,
    useCreateStudyset,
    useGetStudyset,
    useUpdateStudyset,
} from 'state/api/studysetsAPI';
import { useGetUser } from 'state/api/usersAPI';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import CreateSetHeader from './CreateSetHeader';
import { AddCardButton, AddCardIcon, CreateSetPage } from './CreateSetStyles';
import ImportCardsModal from './ImportCardsModal/ImportCardsModal';
import EditorCards from './EditorCards';
import SetModificationButtons from './SetModificationButtons';
import SaveConflictDialog from './SaveConflictDialog';
import { StudyLoading } from 'views/Study/shared/StudyLoadState';
import UnsavedChangesDialog from 'components/UnsavedChangesDialog/UnsavedChangesDialog';
import { useTakePending } from 'shared/audio/recorder/pendingTake';
import { useUnsavedChangesGuard } from 'shared/hooks/useUnsavedChangesGuard';
import { EMPTY_CARD } from 'shared/constants';
import {
    addCard,
    addFileToCard,
    cardIndex,
    type CardPlace,
    type EditorForm,
    formChanged,
    generateEmptyCards,
    isEmptyCard,
    isUntouchedCard,
} from 'shared/utilities/createUtils';
import { swapSides } from 'shared/utilities/cardSides';
import { findEditorDuplicates } from 'shared/utilities/duplicateCards';
import { Create } from '@mui/icons-material';
import NamedColorsDialog from 'components/NamedColorsDialog/NamedColorsDialog';
import type {
    Card,
    CardFileMetadata,
    Studyset,
    Updates,
    UUID,
} from 'shared/types';
import { SimpleFlexContainer, SpacedFlexContainer } from 'styles/AppStyles';
import {
    Alert,
    Button,
    SelectChangeEvent,
    Tooltip,
    Typography,
} from '@mui/material';
import { useGlobalStore } from 'state/stores/global';
import { useCreateSetStore } from 'state/stores/createSet';
import type { DragEndEvent } from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';
import {
    LANGUAGE_SIDES,
    mergeTextbookCredits,
    readSetLanguages,
    type SetLanguages,
    swapSetLanguages,
    type TextbookCredit,
} from '@quizaroni/shared-types';
import SetCredit from 'components/SetCredit/SetCredit';
import { useTranslation } from 'react-i18next';
import {
    mergeStudysetSave,
    same,
    type StudysetConflict,
} from 'shared/utilities/mergeStudyset';
import { randomUUID } from 'shared/utilities/uuid';

type SaveConflict = {
    base: Studyset;
    updates: Updates;
    current: Studyset;
    conflicts: StudysetConflict[];
};

const NO_LANGUAGES: Required<SetLanguages> = {
    termLanguage: '',
    definitionLanguage: '',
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
        error: studysetError,
        isLoading: isStudySetLoading,
        isFetching: isStudysetFetching,
        isFetchedAfterMount,
        isPaused,
        refetch: refetchStudyset,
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
            // Offline, fail instead of pausing, so Retry sends a request.
            networkMode: 'always',
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
        }
    );
    const selectedStudyset = studysetResponse?.studyset ?? ({} as Studyset);

    const { mutate: createStudyset } = useCreateStudyset('blank', {
        networkMode: 'always',
    });
    const [newStudysetUUID, setNewStudysetUUID] = useState(randomUUID);
    const { mutate: updateStudyset } = useUpdateStudyset({
        errorToast: 'create.saveFailed',
        optimistic: false,
        askOnConflict: true,
        // Offline, fail instead of pausing, so the user knows (#667).
        networkMode: 'always',
    });

    /* Local State */
    const [title, setTitle] = useState<string>('');
    const [description, setDescription] = useState<string>('');
    const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
    const [languages, setLanguages] = useState(NO_LANGUAGES);
    // What the form was filled with: a blank set at /create, the loaded set
    // otherwise. The form has unsaved changes when it differs from this.
    const [savedForm, setSavedForm] = useState<EditorForm>(() => ({
        title: '',
        description: '',
        labels: [],
        languages: NO_LANGUAGES,
        cards: [{ ...EMPTY_CARD, cardUUID: randomUUID() }],
    }));
    const [createdSetCards, setCreatedSetCards] = useState<Card[]>(
        savedForm.cards
    );
    const [creditedImports, setCreditedImports] = useState<
        { credits: TextbookCredit[]; cardUUIDs: string[] }[]
    >([]);
    // A saved credit can't be taken off a set again, so an import counts only
    // while the set still has one of its cards.
    const importedCredits = useMemo(() => {
        if (creditedImports.length === 0) return [];
        const present = new Set(createdSetCards.map((card) => card.cardUUID));
        return mergeTextbookCredits(
            ...creditedImports
                .filter(({ cardUUIDs }) =>
                    cardUUIDs.some((id) => present.has(id))
                )
                .map(({ credits }) => credits)
        );
    }, [creditedImports, createdSetCards]);
    const shownCredits = mergeTextbookCredits(
        selectedStudyset.credits,
        importedCredits
    );
    // Undo tracks single-card adds and deletes across reorders. Other list
    // edits start fresh so the shortcut can't silently undo an older change.
    const [actionsStack, setActionsStack] = useState<any[]>([]);

    const mainButtonDisabled = useMemo(() => !title, [title]);
    const hasUnsavedChanges = useMemo(
        () =>
            formChanged(
                {
                    title,
                    description,
                    labels: selectedLabels,
                    languages,
                    cards: createdSetCards,
                },
                savedForm
            ),
        [
            title,
            description,
            selectedLabels,
            languages,
            createdSetCards,
            savedForm,
        ]
    );
    const takePending = useTakePending();
    const { blocker, allowLeaving } = useUnsavedChangesGuard(
        hasUnsavedChanges || takePending
    );

    // Not in the caller's library (#175). The set page has a read-only public
    // view for it. A set deleted elsewhere mid-edit stays open, so what was
    // typed isn't thrown away, even if the typing is then undone.
    const isMissing = !!studysetUUID && isHttpStatus(studysetError, 404);
    const keepMissingOpen = useRef(false);
    if (!isMissing) keepMissingOpen.current = false;
    else if (hasUnsavedChanges) keepMissingOpen.current = true;
    const isOutsideLibrary = isMissing && !keepMissingOpen.current;
    // An error left by another page doesn't count until this page's own
    // refetch is done. A read another page left paused offline does: this page
    // joins it, and it never fails.
    const showRefreshFailed =
        !!studysetUUID &&
        !isMissing &&
        (isPaused || (!!studysetError && isFetchedAfterMount));
    useEffect(() => {
        if (!isOutsideLibrary) return;
        toast.info(t('create.notInLibrary'), {
            position: toast.POSITION.BOTTOM_LEFT,
            toastId: 'edit-not-in-library',
        });
        void navigate(`/view/${studysetUUID}`, { replace: true });
    }, [isOutsideLibrary, studysetUUID]);

    /* User Input Error Checking */
    const [showErrorText, setShowErrorText] = useState({
        titleInput: false,
        descInput: false,
    });

    const [showImportModal, setShowImportModal] = useState<boolean>(false);
    const [saveConflict, setSaveConflict] = useState<SaveConflict | null>(null);

    // The saved set the form was filled from. A save is merged against it if
    // the set was changed elsewhere since (#610).
    const baseRef = useRef(selectedStudyset);

    useBrowserTitle(t(studysetUUID ? 'pageTitles.edit' : 'pageTitles.create'));

    /* #region Drag and Drop */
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
    // A card can have several uploads in flight, even on the same side.
    // Give each one its own entry so finishing one only releases that one.
    const [pendingUploads, setPendingUploads] = useState<{ cardUUID: UUID }[]>(
        []
    );
    const onUploadStart = useCallback((cardUUID: UUID) => {
        const upload = { cardUUID };
        setPendingUploads((current) => [...current, upload]);
        return () =>
            setPendingUploads((current) => current.filter((u) => u !== upload));
    }, []);

    const handleUndoAction = useCallback(() => {
        const newActionsStack = [...actionsStack];
        const lastAction = newActionsStack.pop();
        if (!lastAction) {
            return;
        }
        // The file isn't on the card yet. Keep the undo entry too, so a
        // failed upload can still be followed by undoing the blank card.
        if (
            lastAction.actionType === 'addCard' &&
            pendingUploads.some((u) => u.cardUUID === lastAction.cardUUID)
        ) {
            return;
        }
        const { undoCallback } = lastAction;
        undoCallback(createdSetCards, setCreatedSetCards);
        setActionsStack(newActionsStack);
    }, [createdSetCards, actionsStack, pendingUploads]);

    /* */
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (
                event.ctrlKey &&
                event.altKey &&
                !event.shiftKey &&
                event.key.toLowerCase() === 'z'
            ) {
                handleUndoAction();
            }
        };

        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [handleUndoAction]);

    // The set the form was last filled from. A background save or refetch of
    // the same set hands over a new object; filling again then would replace
    // what was typed (#612), so it only happens while nothing was edited.
    const filledFor = useRef<string>();
    useEffect(() => {
        // Not isSuccess: a cached set whose last refetch failed still has data.
        if (!studysetResponse?.studyset) return;
        if (filledFor.current === studysetUUID && hasUnsavedChanges) return;
        filledFor.current = studysetUUID;
        const { cards, description, title } = selectedStudyset;
        const labels = selectedStudyset.labels || [];
        const languages = {
            ...NO_LANGUAGES,
            ...readSetLanguages(selectedStudyset.metadata),
        };
        baseRef.current = selectedStudyset;
        setSavedForm({ cards, description, labels, languages, title });
        setCreatedSetCards(cards);
        setActionsStack([]);
        setDescription(description);
        setSelectedLabels(labels);
        setLanguages(languages);
        setTitle(title);
    }, [selectedStudyset]);

    // Without this, the editor's own upload would look like a change made
    // elsewhere: the server has already added the file to the stored card.
    const onFileAttached = useCallback(
        (cardUUID: UUID, file: CardFileMetadata) => {
            const base = baseRef.current;
            baseRef.current = {
                ...base,
                cards: addFileToCard(base.cards, cardUUID, file),
            };
            // Nor is it an unsaved change.
            setSavedForm((form) => ({
                ...form,
                cards: addFileToCard(form.cards, cardUUID, file),
            }));
        },
        []
    );

    // The set page announces the save, so there's no success toast (#555).
    const openSaved = (uuid: string) => {
        allowLeaving();
        void navigate(`/view/${uuid}`, { state: { saved: true } });
    };

    const saveExisting = (id: UUID, updates: Updates, base: Studyset) =>
        updateStudyset(
            { studysetUUID: id, updates, base },
            {
                onSuccess: () => openSaved(id),
                onError: (error) => {
                    if (!(error instanceof StudysetConflictError)) return;
                    const { current, conflicts } = error;
                    setSaveConflict({ base, updates, current, conflicts });
                },
            }
        );

    const resolveConflict = (prefer: 'mine' | 'theirs') => {
        if (!saveConflict || !studysetUUID) return;
        setSaveConflict(null);
        const { updates } = mergeStudysetSave({ ...saveConflict, prefer });
        saveExisting(studysetUUID, updates, saveConflict.current);
    };

    /**
     * Update studyset with new changes
     */
    const saveChanges = () => {
        const newCredits = importedCredits.length > 0 && {
            credits: importedCredits,
        };
        // Only what changed, so a save can't undo a change made elsewhere.
        const changedLanguages = LANGUAGE_SIDES.filter(
            (side) => languages[side] !== savedForm.languages[side]
        ).map((side) => [side, languages[side]]);
        const newLanguages = changedLanguages.length > 0 && {
            metadata: Object.fromEntries(changedLanguages) as SetLanguages,
        };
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
                    ...newLanguages,
                    ...newCredits,
                },
                {
                    onSuccess: () => openSaved(newStudysetUUID),
                    onError: (error) => {
                        console.error('Error creating studyset:', error);
                        // An earlier try did land and the set was edited
                        // since, so this one becomes a set of its own. New card
                        // ids too: study progress is stored per card id.
                        if (isHttpStatus(error, 409)) {
                            setNewStudysetUUID(randomUUID());
                            const newIds = new Map<string, UUID>();
                            const newId = (id: string) => {
                                const known = newIds.get(id) ?? randomUUID();
                                newIds.set(id, known);
                                return known;
                            };
                            setCreatedSetCards((cards) =>
                                cards.map((card) => ({
                                    ...card,
                                    cardUUID: newId(card.cardUUID),
                                }))
                            );
                            setCreditedImports((imports) =>
                                imports.map(({ credits, cardUUIDs }) => ({
                                    credits,
                                    cardUUIDs: cardUUIDs.map(newId),
                                }))
                            );
                            // Its entries name the old ids.
                            setActionsStack([]);
                        }
                        const message =
                            accountLimitMessage(error) ??
                            (isHttpStatus(error, 413)
                                ? 'create.tooLarge'
                                : 'create.saveFailed');
                        toast.error(t(message), {
                            position: toast.POSITION.BOTTOM_LEFT,
                        });
                    },
                }
            );
            return;
        }

        saveExisting(
            studysetUUID,
            {
                cards: createdSetCards,
                title,
                description,
                labels: selectedLabels,
                ...newLanguages,
                ...newCredits,
            },
            baseRef.current
        );
    };

    /**
     * Update a given card input's value in the array storing the cards.
     * Stable across renders (functional update) and copies only the edited
     * card, so the memoized card inputs that did not change can skip rendering.
     */
    const updateCardValue = useCallback(
        (place: CardPlace, property: string, value: any) => {
            setCreatedSetCards((cards) => {
                const index = cardIndex(cards, place);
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
        (event: any, property: string, place: CardPlace) => {
            updateCardValue(place, property, event.hex);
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
    const confirmsDeletesRef = useRef(true);
    confirmsDeletesRef.current =
        userData.user?.metadata?.confirmDestructiveActions !== false;
    const confirmsDeletes = useCallback(() => confirmsDeletesRef.current, []);

    // Deferred so typing stays responsive on large sets; hints are keyed by
    // cardUUID and numbered from the current array at render time, so a drag
    // or delete never points a stale hint at the wrong card.
    const deferredCards = useDeferredValue(createdSetCards);
    const duplicateHints = useMemo(
        () => findEditorDuplicates(deferredCards),
        [deferredCards]
    );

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

    const onLanguagesChange = (changed: SetLanguages) => {
        setLanguages((current) => ({ ...current, ...changed }));
    };

    const handleAddCard = () => {
        addCard({
            createdSetCards,
            setStateCallback: setCreatedSetCards,
            actionsStack,
            setActionsStack,
        });
    };

    const handleImportCards = (
        importedCards: Card[],
        credits?: TextbookCredit[],
        importedLanguages?: SetLanguages
    ) => {
        // Cards that are already here may be in other languages.
        if (importedLanguages && createdSetCards.every(isEmptyCard)) {
            setLanguages((current) =>
                same(current, NO_LANGUAGES)
                    ? { ...current, ...importedLanguages }
                    : current
            );
        }
        if (importedCards.length) {
            setActionsStack([]);
            // A new set's starter card would be saved as a blank first card. In
            // a saved set, a blank card can have progress or a running upload.
            const kept = studysetUUID
                ? createdSetCards
                : createdSetCards.filter((card) => !isUntouchedCard(card));
            setCreatedSetCards([...kept, ...importedCards]);
        }
        if (credits) {
            const cardUUIDs = importedCards.map((card) => card.cardUUID);
            setCreditedImports((imports) => [
                ...imports,
                { credits, cardUUIDs },
            ]);
        }
    };

    /* Advanced Section Functions */

    const onBlankInputsSubmit = () => {
        if (blankCardsCount > 0) setActionsStack([]);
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
            (card) => !isEmptyCard(card)
        );
        if (nonEmptyCards.length === createdSetCards.length) {
            toast.info(t('create.noEmptyCards'), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
            return;
        }
        setActionsStack([]);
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

    const swapAllSides = () => {
        setActionsStack([]);
        setCreatedSetCards(createdSetCards.map(swapSides));
        setLanguages(swapSetLanguages);
    };

    const handleReverseAllCards = () => {
        swapAllSides();
        toast.success(t('create.reversedAllCards'), {
            position: toast.POSITION.BOTTOM_LEFT,
        });
    };

    // While a set loads, the title is only empty because the form isn't filled.
    const showSaveDisabledReason =
        mainButtonDisabled && filledFor.current === studysetUUID;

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
        languages,
        onDescriptionChange,
        onLabelsChange,
        onLanguagesChange,
        onTitleChange,
        title,
        mainButtonDisabled,
        showSaveDisabledReason,
    };

    // Until it is filled from the loaded set the form is blank, and saving it
    // would write that over the real one.
    if (
        studysetUUID &&
        (isOutsideLibrary || filledFor.current !== studysetUUID)
    ) {
        if (isOutsideLibrary || isStudySetLoading) return <StudyLoading />;
        // Loaded: the effect above fills the form right after this render.
        if (studysetResponse?.studyset) return null;
        return (
            <CreateSetPage className="create-set-page">
                <Alert
                    severity="error"
                    action={
                        <Button
                            color="inherit"
                            size="small"
                            onClick={() => void refetchStudyset()}
                        >
                            {t('buttons.retry')}
                        </Button>
                    }
                >
                    {t('classSet.loadFailed')}
                </Alert>
            </CreateSetPage>
        );
    }

    return (
        <>
            <CreateSetPage className="create-set-page">
                {showRefreshFailed && (
                    <Alert
                        severity="warning"
                        action={
                            <Button
                                color="inherit"
                                size="small"
                                disabled={isStudysetFetching}
                                onClick={() => void refetchStudyset()}
                            >
                                {t('buttons.retry')}
                            </Button>
                        }
                    >
                        {t('create.refreshFailed')}
                    </Alert>
                )}
                <CreateSetHeader {...headerProps} />
                <SetCredit credits={shownCredits} />
                <SpacedFlexContainer>
                    <SimpleFlexContainer style={{ gap: '0.5rem' }}>
                        <Typography variant="h6" component="h2">
                            {t('create.cardCount', {
                                count: createdSetCards.length ?? 0,
                            })}
                        </Typography>
                    </SimpleFlexContainer>
                    <SetModificationButtons
                        studysetCards={createdSetCards}
                        setCardsCallback={setCreatedSetCards}
                        setShowImportModal={setShowImportModal}
                        onSwapAll={swapAllSides}
                    />
                </SpacedFlexContainer>
                <EditorCards
                    cards={createdSetCards}
                    confirmsDeletes={confirmsDeletes}
                    duplicateHints={duplicateHints}
                    getActionsStack={getActionsStack}
                    getCreatedSetCards={getCreatedSetCards}
                    onColorChange={onColorChange}
                    onDragEnd={handleDragEnd}
                    onFileAttached={onFileAttached}
                    onUploadStart={onUploadStart}
                    setActionsStack={setActionsStack}
                    setCreatedSetCards={setCreatedSetCards}
                    updateCardValue={updateCardValue}
                />
                <AddCardButton variant="contained" onClick={handleAddCard}>
                    <AddCardIcon />
                    {t('create.addCard')}
                </AddCardButton>
                <Button
                    variant="contained"
                    onClick={saveChanges}
                    size="large"
                    disabled={mainButtonDisabled}
                    aria-describedby={
                        showSaveDisabledReason
                            ? 'create-save-disabled-reason'
                            : undefined
                    }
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
                    existingCredits={shownCredits}
                />
            )}
            {saveConflict && (
                <SaveConflictDialog
                    conflicts={saveConflict.conflicts}
                    onKeep={resolveConflict}
                    onClose={() => setSaveConflict(null)}
                />
            )}
            {blocker.state === 'blocked' && (
                <UnsavedChangesDialog
                    onStay={blocker.reset}
                    onLeave={blocker.proceed}
                />
            )}
            {namedColorsDialogProps.open && <NamedColorsDialog />}
            <ScrollToTopFab />
        </>
    );
};

export default CreateSet;
