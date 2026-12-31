import {
    FormatColorText,
    FormatColorFill,
    SwapHoriz,
    ContentCopy,
    Delete,
} from '@mui/icons-material';
import { Tooltip, IconButton, Typography } from '@mui/material';
import { BoldTypography, SpacedFlexContainer } from 'styles/AppStyles';
import CustomColorPicker from 'components/CustomColorPicker/CustomColorPicker';
import {
    cardIndex,
    type CardPlace,
    swapCard,
    duplicateCard,
    deleteCard,
} from 'shared/utilities/createUtils';
import { CardActions } from '../CreateSetStyles';
import { CardNumberText, DuplicateContext } from './cardNumber';
import {
    Dispatch,
    memo,
    type ReactNode,
    SetStateAction,
    useContext,
    useRef,
    useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Card, ColorPickerType, TODO } from 'shared/types';
import type { TFunction } from 'i18next';
import { DuplicateKind } from 'shared/utilities/duplicateCards';

type Props = {
    getActionsStack: () => TODO[];
    getCreatedSetCards: () => Card[];
    setActionsStack: Dispatch<SetStateAction<TODO[]>>;
    applyBackgroundColor: boolean;
    applyTextColor: boolean;
    getPlace: () => CardPlace;
    backgroundColor: string;
    textColor: string;
    onColorChange: any;
    setApplyBackgroundColor: Dispatch<SetStateAction<boolean>>;
    setApplyTextColor: Dispatch<SetStateAction<boolean>>;
    setStateCallback: Dispatch<SetStateAction<any>>;
    updateCardValue: any;
};
// Static keys (not t(`create.${kind}`)) so i18next-cli can see them.
const duplicateHintText = (
    t: TFunction,
    kind: DuplicateKind,
    number: number
): string => {
    switch (kind) {
        case 'exact':
            return t('create.duplicateOfCard', { number });
        case 'sameTerm':
            return t('create.sameTermAsCard', { number });
        case 'reversed':
            return t('create.reversedOfCard', { number });
        case 'similar':
            return t('create.possibleDuplicateOfCard', { number });
    }
};
// Always there, so a screen reader announces the text when it appears.
const DuplicateHint = () => {
    const { t } = useTranslation();
    const hint = useContext(DuplicateContext);
    return (
        <Typography
            role="status"
            variant="caption"
            color="warning.main"
            sx={{ display: 'block' }}
        >
            {hint && duplicateHintText(t, hint.kind, hint.number)}
        </Typography>
    );
};

const NewCardHeader = ({
    applyBackgroundColor,
    applyTextColor,
    getCreatedSetCards,
    getPlace,
    backgroundColor,
    textColor,
    onColorChange,
    getActionsStack,
    setActionsStack,
    setApplyBackgroundColor,
    setApplyTextColor,
    setStateCallback,
    updateCardValue,
}: Props) => {
    const { t } = useTranslation();
    const buttonRefs = {
        textColor: useRef<HTMLButtonElement>(null),
        backgroundColor: useRef<HTMLButtonElement>(null),
    };
    const [openPicker, setOpenPicker] = useState<ColorPickerType | null>(null);

    const pickers = {
        textColor: {
            label: t('create.changeTextColor'),
            color: textColor,
            applied: applyTextColor,
            setApplied: setApplyTextColor,
        },
        backgroundColor: {
            label: t('create.changeBackgroundColor'),
            color: backgroundColor,
            applied: applyBackgroundColor,
            setApplied: setApplyBackgroundColor,
        },
    };

    const showPicker = (type: ColorPickerType) => {
        // The picker marks the card's color, so the card has to show it.
        if (pickers[type].color) pickers[type].setApplied(true);
        setOpenPicker(type);
    };

    const changeColor = (type: ColorPickerType, hex: string) => {
        onColorChange({ hex }, type, getPlace());
        pickers[type].setApplied(true);
    };

    /** Runs a card action on the latest cards, if this card is among them. */
    const withCard = (
        action: (createdSetCards: Card[], index: number) => void
    ) => {
        const createdSetCards = getCreatedSetCards();
        const index = cardIndex(createdSetCards, getPlace());
        if (index >= 0) action(createdSetCards, index);
    };

    const colorButton = (type: ColorPickerType, icon: ReactNode) => (
        <Tooltip title={pickers[type].label} placement="top">
            <IconButton
                ref={buttonRefs[type]}
                onClick={() => showPicker(type)}
                aria-label={pickers[type].label}
                aria-haspopup="dialog"
                aria-expanded={openPicker === type}
                sx={
                    openPicker === type
                        ? { backgroundColor: 'action.hover' }
                        : undefined
                }
            >
                {icon}
            </IconButton>
        </Tooltip>
    );

    return (
        <SpacedFlexContainer>
            <div>
                <BoldTypography variant="h6" component="h3" color="primary">
                    <CardNumberText>
                        {(number) => t('create.cardNumber', { number })}
                    </CardNumberText>
                </BoldTypography>
                <DuplicateHint />
            </div>
            <CardActions>
                {colorButton(
                    'textColor',
                    <FormatColorText fontSize="medium" />
                )}
                {colorButton(
                    'backgroundColor',
                    <FormatColorFill fontSize="medium" />
                )}
                {openPicker && (
                    <CustomColorPicker
                        anchorEl={buttonRefs[openPicker].current}
                        label={pickers[openPicker].label}
                        color={pickers[openPicker].color}
                        applyColor={pickers[openPicker].applied}
                        onClose={() => setOpenPicker(null)}
                        onChange={(hex) => changeColor(openPicker, hex)}
                        onResetColor={() =>
                            updateCardValue(getPlace(), openPicker, '')
                        }
                        onApplyColor={() =>
                            pickers[openPicker].setApplied(
                                (applied) => !applied
                            )
                        }
                    />
                )}
                <Tooltip title={t('create.swapTermDefinition')} placement="top">
                    <IconButton
                        onClick={() =>
                            withCard((createdSetCards, index) =>
                                swapCard({
                                    createdSetCards,
                                    index,
                                    setStateCallback,
                                })
                            )
                        }
                        aria-label={t('create.swapTermDefinition')}
                    >
                        <SwapHoriz fontSize="medium" />
                    </IconButton>
                </Tooltip>
                <Tooltip title={t('buttons.duplicate')} placement="top">
                    <IconButton
                        onClick={() =>
                            withCard((createdSetCards, index) =>
                                duplicateCard({
                                    createdSetCards,
                                    index,
                                    setStateCallback,
                                })
                            )
                        }
                        aria-label={t('create.duplicateCard')}
                    >
                        <ContentCopy />
                    </IconButton>
                </Tooltip>
                <Tooltip title={t('create.deleteCard')} placement="top">
                    <IconButton
                        onClick={() =>
                            withCard((createdSetCards, index) =>
                                deleteCard({
                                    createdSetCards,
                                    index,
                                    setStateCallback,
                                    actionsStack: getActionsStack(),
                                    setActionsStack,
                                })
                            )
                        }
                        aria-label={t('create.deleteCard')}
                    >
                        <Delete fontSize="medium" color="error" />
                    </IconButton>
                </Tooltip>
            </CardActions>
        </SpacedFlexContainer>
    );
};

export default memo(NewCardHeader);
