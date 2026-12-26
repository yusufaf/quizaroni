import type {
    TODO,
    Card,
    CardFileMetadata,
    Studyset,
    UUID,
} from 'shared/types';
import { EMPTY_CARD } from '../constants';
import { Dispatch, SetStateAction } from 'react';
import { same } from './mergeStudyset';
import { randomUUID } from './uuid';

type CommonCardUtility = {
    createdSetCards: TODO[];
    setStateCallback: TODO;
};

type CardUtilityWithIndex = CommonCardUtility & {
    index: number;
};

type ActionsStackBaseProps = {
    actionsStack: TODO[];
    setActionsStack: Dispatch<SetStateAction<TODO[]>>;
};

export const generateEmptyCard = (): Card => {
    return { ...EMPTY_CARD, cardUUID: randomUUID() };
};

/**
 * Builds `count` blank cards, each with its own fresh cardUUID.
 */
export const generateEmptyCards = (count: number): Card[] =>
    Array.from({ length: Math.max(0, Math.floor(count)) }, generateEmptyCard);

/**
 * True when both id lists hold the same ids in the same order.
 */
export const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((id, i) => id === b[i]);

export type EditorForm = Pick<
    Studyset,
    'title' | 'description' | 'labels' | 'cards'
>;

/**
 * Whether the editor's form differs from the copy it was filled from. Cards
 * nobody edited keep their object, so the reference check keeps a keystroke
 * on a large set cheap.
 */
export const formChanged = (form: EditorForm, saved: EditorForm): boolean =>
    form.title !== saved.title ||
    form.description !== saved.description ||
    !same(form.labels, saved.labels) ||
    form.cards.length !== saved.cards.length ||
    form.cards.some(
        (card, i) => card !== saved.cards[i] && !same(card, saved.cards[i])
    );

type DeleteCardParams = ActionsStackBaseProps & CardUtilityWithIndex;
/**
 * Handles the deletion of a card from the created set.
 */
export const deleteCard = ({
    index,
    createdSetCards,
    setStateCallback,
    actionsStack,
    setActionsStack,
}: DeleteCardParams): void => {
    const newCreatedSetCards = [...createdSetCards];
    const cardBeingDeleted = newCreatedSetCards[index];
    newCreatedSetCards.splice(index, 1);
    setStateCallback(newCreatedSetCards);

    const newActionsStack = [...actionsStack].concat({
        actionType: 'deleteCard',
        undoCallback: (createdSetCards: TODO[], setStateCallback: TODO) => {
            const newCreatedSetCards = [...createdSetCards];
            newCreatedSetCards.splice(index, 0, cardBeingDeleted);
            setStateCallback(newCreatedSetCards);
        },
        redoCallback: (createdSetCards: TODO[], setStateCallback: TODO) => {
            const newCreatedSetCards = [...createdSetCards].filter(
                (c) => c.cardUUID !== cardBeingDeleted.cardUUID
            );
            setStateCallback(newCreatedSetCards);
        },
    });
    setActionsStack(newActionsStack);
};

type AddCreateCardInputParams = CommonCardUtility & {
    EMPTY_CARD: TODO;
};
/**
 * Handles the addition of a new card input
 */
export const addCreateCardInput = ({
    createdSetCards,
    EMPTY_CARD,
    setStateCallback,
}: AddCreateCardInputParams): void => {
    const newEmptyCard = { ...EMPTY_CARD, cardUUID: randomUUID() };
    setStateCallback(createdSetCards.concat(newEmptyCard));
};

type DuplicateCardParams = CardUtilityWithIndex;
/**
 * Handles the duplication of a card
 */
export const duplicateCard = ({
    index,
    createdSetCards,
    setStateCallback,
}: DuplicateCardParams): void => {
    const duplicateCard = {
        ...createdSetCards[index],
        cardUUID: randomUUID(),
    };
    setStateCallback([...createdSetCards].concat(duplicateCard));
};

/**
 * Handles the reversal of the created set cards
 */
export const handleReverse = ({
    createdSetCards,
    setStateCallback,
}: CommonCardUtility) => {
    setStateCallback([...createdSetCards].reverse());
};

/** The card with its two sides exchanged, files included. */
export const swapSides = (card: Card): Card => ({
    ...card,
    term: card.definition,
    definition: card.term,
    files: (card.files ?? []).map((file) => ({
        ...file,
        association: file.association === 'term' ? 'definition' : 'term',
    })),
});

/** No text on either side and no files. */
export const isEmptyCard = (card: Card): boolean =>
    !card.term?.trim() && !card.definition?.trim() && !card.files?.length;

type SwapCardParams = CardUtilityWithIndex;
/**
 * Handles the swapping of a card's term and definition
 * @param index
 */
export const swapCard = ({
    createdSetCards,
    setStateCallback,
    index,
}: SwapCardParams): void => {
    const newCreatedSetCards = [...createdSetCards];
    newCreatedSetCards[index] = swapSides(newCreatedSetCards[index]);
    setStateCallback(newCreatedSetCards);
};

/**
 * Handles the swapping of all the cards
 */
export const swapAllCards = ({
    createdSetCards,
    setStateCallback,
}: CommonCardUtility): void => {
    setStateCallback(createdSetCards.map(swapSides));
};

type AddCardParams = ActionsStackBaseProps & {
    createdSetCards: TODO[];
    setStateCallback: TODO;
    index?: number;
};
/**
 * Adds a card
 */
export const addCard = ({
    index,
    createdSetCards,
    setStateCallback,
    actionsStack = [],
    setActionsStack,
}: AddCardParams): void => {
    const newCreatedSetCards = [...createdSetCards];
    const indexToUse =
        index !== undefined ? index + 1 : newCreatedSetCards.length;
    const cardToAdd = generateEmptyCard();
    newCreatedSetCards.splice(indexToUse, 0, cardToAdd);
    setStateCallback(newCreatedSetCards);

    const newActionsStack = [...actionsStack].concat({
        actionType: 'addCard',
        undoCallback: (createdSetCards: TODO[], setStateCallback: TODO) => {
            const newCreatedSetCards = [...createdSetCards].filter(
                (value) => value.cardUUID !== cardToAdd.cardUUID
            );
            setStateCallback(newCreatedSetCards);
        },
    });
    setActionsStack(newActionsStack);
};

/* ==== Actions Stack ==== */

// A functional update by card id, so several uploads finishing at once each
// land on the latest cards instead of a stale copy.
export const addFileToCard = (
    cards: Card[],
    cardUUID: UUID,
    file: CardFileMetadata
): Card[] =>
    cards.map((card) =>
        card.cardUUID === cardUUID &&
        !card.files?.some(({ key }) => key === file.key)
            ? { ...card, files: [...(card.files ?? []), file] }
            : card
    );
