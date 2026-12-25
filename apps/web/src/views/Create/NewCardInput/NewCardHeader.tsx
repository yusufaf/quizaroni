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
    swapCard,
    duplicateCard,
    deleteCard,
} from 'shared/utilities/createUtils';
import { CenterActions, RightActions } from '../CreateSetStyles';
import { Dispatch, SetStateAction, useEffect, useRef, useState } from 'react';
import { useTheme } from 'theme/useTheme';
import { useTranslation } from 'react-i18next';
import { ColorPickerType, TODO } from 'shared/types';
import type { TFunction } from 'i18next';
import { DuplicateKind } from 'shared/utilities/duplicateCards';

type Props = {
    getActionsStack: () => TODO[];
    getCreatedSetCards: () => any[];
    setActionsStack: Dispatch<SetStateAction<TODO[]>>;
    applyBackgroundColor: boolean;
    applyTextColor: boolean;
    duplicateKind?: DuplicateKind;
    duplicateOfNumber?: number;
    index: number;
    localBackgroundColor: string;
    localTextColor: string;
    onColorChange: any;
    setApplyBackgroundColor: Dispatch<SetStateAction<boolean>>;
    setApplyTextColor: Dispatch<SetStateAction<boolean>>;
    setLocalBackgroundColor: Dispatch<SetStateAction<string>>;
    setLocalTextColor: Dispatch<SetStateAction<string>>;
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

const NewCardHeader = ({
    applyBackgroundColor,
    applyTextColor,
    duplicateKind,
    duplicateOfNumber,
    getCreatedSetCards,
    index,
    localBackgroundColor,
    localTextColor,
    onColorChange,
    getActionsStack,
    setActionsStack,
    setApplyBackgroundColor,
    setApplyTextColor,
    setLocalBackgroundColor,
    setLocalTextColor,
    setStateCallback,
    updateCardValue,
}: Props) => {
    const { t } = useTranslation();
    const { muiTheme } = useTheme();
    const textColorButtonRef = useRef(null);
    const backgroundColorButtonRef = useRef(null);

    const [showTextColorPicker, setShowTextColorPicker] =
        useState<boolean>(false);
    const [showBackgroundColorPicker, setShowBackgroundColorPicker] =
        useState<boolean>(false);

    useEffect(() => {
        if (showTextColorPicker || showBackgroundColorPicker) {
            const elements = document.querySelectorAll('[id]');
            for (const el of elements) {
                if (el.id.startsWith('rc-editable-input')) {
                    const domElement = document.getElementById(el.id);
                    if (domElement instanceof HTMLElement) {
                        domElement.style.color = muiTheme.palette.text.primary;
                        domElement.style.background =
                            muiTheme.palette.background.paper;
                        break;
                    }
                }
            }
        }
    }, [showTextColorPicker, showBackgroundColorPicker, muiTheme]);

    const toggleBackgroundColorPicker = () => {
        setShowTextColorPicker(false);
        setShowBackgroundColorPicker(!showBackgroundColorPicker);
    };

    const toggleTextColorPicker = () => {
        setShowBackgroundColorPicker(false);
        setShowTextColorPicker(!showTextColorPicker);
    };

    const onColorPickerChange = (e, type: ColorPickerType) => {
        const localStateCallback =
            type === 'textColor' ? setLocalTextColor : setLocalBackgroundColor;
        onColorChange(e, type, index);
        localStateCallback(e.hex);
    };

    const resetColor = (type: ColorPickerType) => {
        const localStateCallback =
            type === 'textColor' ? setLocalTextColor : setLocalBackgroundColor;
        updateCardValue(index, type, '');
        localStateCallback('');
    };

    const toggleApplyColor = (type: ColorPickerType) => {
        if (type === 'textColor') {
            setApplyTextColor(!applyTextColor);
        } else {
            setApplyBackgroundColor(!applyBackgroundColor);
        }
    };

    const colorPickerActiveStyling = {
        backgroundColor: muiTheme.palette.action.hover,
    };

    return (
        <SpacedFlexContainer>
            <div>
                <BoldTypography variant="h6" component="h3" color="primary">
                    {t('create.cardNumber', { number: index + 1 })}
                </BoldTypography>
                {duplicateKind && duplicateOfNumber !== undefined && (
                    <Typography
                        variant="caption"
                        color="warning.main"
                        sx={{ display: 'block' }}
                    >
                        {duplicateHintText(t, duplicateKind, duplicateOfNumber)}
                    </Typography>
                )}
            </div>
            <CenterActions>
                <Tooltip title={t('create.changeTextColor')} placement="top">
                    <IconButton
                        ref={textColorButtonRef}
                        onClick={toggleTextColorPicker}
                        aria-label={t('create.changeTextColor')}
                        sx={showTextColorPicker ? colorPickerActiveStyling : {}}
                    >
                        <FormatColorText fontSize="medium" />
                    </IconButton>
                </Tooltip>
                {showTextColorPicker && (
                    <CustomColorPicker
                        applyColor={applyTextColor}
                        color={localTextColor}
                        additionalRefs={[textColorButtonRef]}
                        onClose={() => setShowTextColorPicker(false)}
                        onChange={(e) => onColorPickerChange(e, 'textColor')}
                        onResetColor={() => resetColor('textColor')}
                        onApplyColor={() => toggleApplyColor('textColor')}
                    />
                )}
                <Tooltip
                    title={t('create.changeBackgroundColor')}
                    placement="top"
                >
                    <IconButton
                        ref={backgroundColorButtonRef}
                        onClick={toggleBackgroundColorPicker}
                        aria-label={t('create.changeBackgroundColor')}
                        sx={
                            showBackgroundColorPicker
                                ? colorPickerActiveStyling
                                : {}
                        }
                    >
                        <FormatColorFill fontSize="medium" />
                    </IconButton>
                </Tooltip>
                {showBackgroundColorPicker && (
                    <CustomColorPicker
                        applyColor={applyBackgroundColor}
                        color={localBackgroundColor}
                        additionalRefs={[backgroundColorButtonRef]}
                        onClose={() => setShowBackgroundColorPicker(false)}
                        onChange={(e) =>
                            onColorPickerChange(e, 'backgroundColor')
                        }
                        onResetColor={() => resetColor('backgroundColor')}
                        onApplyColor={() => toggleApplyColor('backgroundColor')}
                        style={{
                            left: '4rem',
                        }}
                    />
                )}
                <Tooltip title={t('create.swapTermDefinition')} placement="top">
                    <IconButton
                        onClick={() =>
                            swapCard({
                                createdSetCards: getCreatedSetCards(),
                                index,
                                setStateCallback,
                            })
                        }
                        aria-label={t('create.swapTermDefinition')}
                    >
                        <SwapHoriz fontSize="medium" />
                    </IconButton>
                </Tooltip>
                <Tooltip title={t('buttons.duplicate')} placement="top">
                    <IconButton
                        onClick={() =>
                            duplicateCard({
                                createdSetCards: getCreatedSetCards(),
                                index,
                                setStateCallback,
                            })
                        }
                        aria-label={t('create.duplicateCard')}
                    >
                        <ContentCopy />
                    </IconButton>
                </Tooltip>
            </CenterActions>
            <RightActions>
                <Tooltip title={t('create.deleteCard')} placement="top">
                    <IconButton
                        onClick={() =>
                            deleteCard({
                                createdSetCards: getCreatedSetCards(),
                                index,
                                setStateCallback,
                                actionsStack: getActionsStack(),
                                setActionsStack,
                            })
                        }
                        aria-label={t('create.deleteCard')}
                    >
                        <Delete fontSize="medium" color="error" />
                    </IconButton>
                </Tooltip>
            </RightActions>
        </SpacedFlexContainer>
    );
};

export default NewCardHeader;
