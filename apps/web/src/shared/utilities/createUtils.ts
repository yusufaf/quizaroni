import type {
    TODO,
    Card,
    CardFileMetadata,
    Studyset,
    UUID,
} from 'shared/types';
import type { SetLanguages } from '@quizaroni/shared-types';
import { EMPTY_CARD } from '../constants';
import { Dispatch, SetStateAction } from 'react';
import { swapSides } from './cardSides';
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

/** A card as it was last rendered, and its position in the list. */
export type CardPlace = { card: Card; at: number };

/**
 * Where a card is in the list, or -1. The position goes first: the list can
 * hold two cards with one UUID (#382), or even the same object twice.
 */
export const cardIndex = (cards: Card[], { card, at }: CardPlace): number => {
    if (cards[at]?.cardUUID === card.cardUUID) return at;
    const same = cards.indexOf(card);
    return same >= 0
        ? same
        : cards.findIndex(({ cardUUID }) => cardUUID === card.cardUUID);
};

export type EditorForm = Pick<
    Studyset,
    'title' | 'description' | 'labels' | 'cards'
> & { languages: Required<SetLanguages> };

/**
 * Whether the editor's form differs from the copy it was filled from. Cards
 * nobody edited keep their object, so the reference check keeps a keystroke
 * on a large set cheap.
 */
export const formChanged = (form: EditorForm, saved: EditorForm): boolean =>
    form.title !== saved.title ||
    form.description !== saved.description ||
    !same(form.labels, saved.labels) ||
    !same(form.languages, saved.languages) ||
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
    const previous = newCreatedSetCards[index - 1];
    const next = newCreatedSetCards[index + 1];
    newCreatedSetCards.splice(index, 1);
    setStateCallback(newCreatedSetCards);

    const newActionsStack = [...actionsStack].concat({
        actionType: 'deleteCard',
        undoCallback: (createdSetCards: Card[], setStateCallback: TODO) => {
            // Dragging or reversing the list can move both neighbours. Prefer
            // the previous one, even if it was edited in the meantime.
            // An old position may now hold a different card with the same
            // UUID (#382). Look for the original object before its UUID.
            const neighbour = (card?: Card) =>
                card ? cardIndex(createdSetCards, { card, at: -1 }) : -1;
            const before = neighbour(previous);
            const after = neighbour(next);
            const newCreatedSetCards = [...createdSetCards];
            const at = before >= 0 ? before + 1 : after >= 0 ? after : index;
            newCreatedSetCards.splice(at, 0, cardBeingDeleted);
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

/** No text on either side and no files. */
export const isEmptyCard = (card: Card): boolean =>
    !card.term?.trim() && !card.definition?.trim() && !card.files?.length;

/** Empty, and nothing else set on it either, such as a color or a note. */
export const isUntouchedCard = (card: Card): boolean =>
    isEmptyCard(card) &&
    !card.notes?.length &&
    !card.categories?.length &&
    !card.important &&
    !card.backgroundColor &&
    !card.textColor;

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
        cardUUID: cardToAdd.cardUUID,
        undoCallback: (cards: Card[], setStateCallback: TODO) => {
            // There's no redo. Only remove this card if it is still blank,
            // including files, colours and any other edits.
            const at = cardIndex(cards, { card: cardToAdd, at: indexToUse });
            if (at < 0 || !same(cards[at], cardToAdd)) return;
            const remaining = [...cards];
            remaining.splice(at, 1);
            setStateCallback(remaining);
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
