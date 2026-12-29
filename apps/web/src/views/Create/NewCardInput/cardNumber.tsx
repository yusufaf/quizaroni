import { createContext, type ReactNode, useContext } from 'react';
import type { DuplicateKind } from 'shared/utilities/duplicateCards';

/** The card's number, counted from 1. */
export const CardNumberContext = createContext(1);

/** Text with the card's number in it: all that renders when the number changes. */
export const CardNumberText = ({
    children,
}: {
    children: (number: number) => ReactNode;
}) => <>{children(useContext(CardNumberContext))}</>;

/** Which card this one repeats, and how. */
export const DuplicateContext = createContext<
    { kind: DuplicateKind; number: number } | undefined
>(undefined);
