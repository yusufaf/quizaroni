import { HelpOutline } from '@mui/icons-material';
import { ClickAwayListener, IconButton, Tooltip } from '@mui/material';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Props = {
    /** The name of what the text explains, for the button's own name. */
    label: string;
    text: string;
};

/**
 * A help icon that shows a short explanation on hover, focus, click or tap.
 *
 * MUI's own touch handling needs a long press and hides the text again after
 * 1.5 s, so a tap goes through `onClick` instead.
 */
const HelpTooltip = ({ label, text }: Props) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const textId = useId();
    const close = () => setOpen(false);

    // Caught before a dialog sees it, or Escape would close the dialog too.
    // The focus can be anywhere while the pointer is over the icon.
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            setOpen(false);
        };
        document.addEventListener('keydown', onKeyDown, { capture: true });
        return () =>
            document.removeEventListener('keydown', onKeyDown, {
                capture: true,
            });
    }, [open]);

    return (
        <>
            <ClickAwayListener onClickAway={close}>
                <Tooltip
                    title={text}
                    open={open}
                    onOpen={() => setOpen(true)}
                    onClose={close}
                    disableTouchListener
                    placement="top"
                    slotProps={{
                        popper: {
                            sx: {
                                // Its icon has scrolled out of view.
                                '&[data-popper-reference-hidden]': {
                                    visibility: 'hidden',
                                },
                            },
                        },
                    }}
                >
                    <IconButton
                        size="small"
                        aria-label={t('helpTooltip.about', { setting: label })}
                        aria-describedby={textId}
                        onClick={() => setOpen(true)}
                        sx={{ flexShrink: 0 }}
                    >
                        <HelpOutline fontSize="small" />
                    </IconButton>
                </Tooltip>
            </ClickAwayListener>
            <span id={textId} hidden>
                {text}
            </span>
        </>
    );
};

export default HelpTooltip;
