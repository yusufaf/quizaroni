import { useEffect, useMemo, useRef } from 'react';
import {
    RestartAlt,
    Visibility,
    VisibilityOff,
    Add,
} from '@mui/icons-material';
import { Box, Button, Popover, Tooltip, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { ExtraPickerButton } from 'views/Create/CreateSetStyles';
import { ExtraPickerContainer } from './styles';
import NamedColorList from './NamedColorList';
import { StyledChromePicker } from 'styles/StyledChromePicker';
import type { NamedColor } from 'shared/types';
import { sortByRecentUse } from 'shared/utilities/namedColors';
import { useGetUser } from 'state/api/usersAPI';
import { useGlobalStore } from 'state/stores/global';
import { useNamedColorUse } from 'state/stores/namedColorUse';

type Props = {
    anchorEl: HTMLElement | null;
    label: string;
    color: string;
    applyColor: boolean;
    onResetColor: () => void;
    onApplyColor: () => void;
    onChange: (hex: string) => void;
    onClose: () => void;
};

/** Open for as long as it is rendered. */
const CustomColorPicker = ({
    anchorEl,
    label,
    applyColor,
    color,
    onResetColor,
    onApplyColor,
    onChange,
    onClose,
}: Props) => {
    const { t } = useTranslation();
    const { namedColorsDialogProps, setNamedColorsDialogProps } =
        useGlobalStore();
    const { data: userData } = useGetUser();
    const userUUID = userData?.user?.userUUID ?? '';
    const namedColors = userData?.user?.metadata?.namedColors;

    // Read once, not subscribed to, so picking a color doesn't move the rows.
    // A saved color changes the list, and then goes to the top.
    const sortedColors = useMemo(
        () =>
            sortByRecentUse(
                // A card without a color used to save an empty one.
                (namedColors ?? []).filter((item) => item.color),
                useNamedColorUse.getState().byUser[userUUID] ?? []
            ),
        [namedColors, userUUID]
    );

    // Closing the dialog returns focus to the button that opened it. The one for
    // saving a first color is gone by then.
    const paperRef = useRef<HTMLDivElement>(null);
    const dialogOpen = Boolean(namedColorsDialogProps.open);
    useEffect(() => {
        if (!dialogOpen && document.activeElement === document.body) {
            paperRef.current?.focus();
        }
    }, [dialogOpen]);

    const pickNamedColor = (item: NamedColor) => {
        useNamedColorUse.getState().recordUse(userUUID, item.name);
        onChange(item.color);
    };

    const saveColor = () => setNamedColorsDialogProps({ open: true, color });
    const manageColors = () =>
        setNamedColorsDialogProps({ open: true, color, showList: true });

    return (
        <Popover
            open
            anchorEl={anchorEl}
            onClose={onClose}
            anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
            transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            // So a card it covers can be scrolled into view.
            disableScrollLock
            slotProps={{
                paper: {
                    ref: paperRef,
                    role: 'dialog',
                    'aria-label': label,
                    // As wide as the picker, so long names wrap.
                    sx: { width: 'min-content' },
                },
            }}
        >
            {namedColors && (
                <Box sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
                    <Box
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            minHeight: '2.5rem',
                            px: '0.75rem',
                        }}
                    >
                        <Typography variant="subtitle2" component="h2">
                            {t('create.namedColors.title')}
                        </Typography>
                        {namedColors.length > 0 && (
                            <Button
                                size="small"
                                onClick={manageColors}
                                aria-label={t('create.namedColors.manageLabel')}
                            >
                                {t('create.namedColors.manage')}
                            </Button>
                        )}
                    </Box>
                    {sortedColors.length > 0 ? (
                        <NamedColorList
                            colors={sortedColors}
                            currentColor={color}
                            label={t('create.namedColors.title')}
                            onPick={pickNamedColor}
                        />
                    ) : (
                        <Box sx={{ px: '0.75rem', pb: '0.75rem' }}>
                            <Typography variant="body2" color="text.secondary">
                                {t('create.namedColors.empty')}
                            </Typography>
                            <Button
                                size="small"
                                variant="outlined"
                                onClick={saveColor}
                                sx={{ mt: '0.5rem' }}
                            >
                                {t('create.namedColors.saveThis')}
                            </Button>
                        </Box>
                    )}
                </Box>
            )}
            <Box sx={{ display: 'flex' }}>
                <StyledChromePicker
                    color={color}
                    onChange={({ hex }) => onChange(hex)}
                    disableAlpha
                    styles={{ default: { picker: { boxShadow: 'none' } } }}
                />
                <ExtraPickerContainer>
                    <Tooltip
                        title={t('create.namedColors.removeColor')}
                        placement="right"
                    >
                        <ExtraPickerButton onClick={onResetColor}>
                            <RestartAlt />
                        </ExtraPickerButton>
                    </Tooltip>

                    <Tooltip
                        title={t('create.namedColors.showColor')}
                        placement="right"
                    >
                        <ExtraPickerButton
                            onClick={onApplyColor}
                            aria-pressed={applyColor}
                        >
                            {applyColor ? <Visibility /> : <VisibilityOff />}
                        </ExtraPickerButton>
                    </Tooltip>

                    <Tooltip
                        title={t('create.namedColors.save')}
                        placement="right"
                    >
                        <ExtraPickerButton onClick={saveColor}>
                            <Add />
                        </ExtraPickerButton>
                    </Tooltip>
                </ExtraPickerContainer>
            </Box>
        </Popover>
    );
};

export default CustomColorPicker;
