import { useId, useLayoutEffect, useRef } from 'react';
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import {
    Box,
    Button,
    Drawer,
    IconButton,
    Tooltip,
    useMediaQuery,
} from '@mui/material';
import { ChevronLeft, ChevronRight } from '@mui/icons-material';
import { useReducedMotion } from 'framer-motion';
import { useTheme } from 'theme/useTheme';
import { BoldTypography } from 'styles/AppStyles';
import { panelPaper, SidePanelTab } from './styles';

type Props = {
    side: 'left' | 'right';
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    icon: ReactElement;
    closeLabel: string;
    /** Buttons that sit beside the collapse button. */
    actions?: ReactNode;
    /** Drop the contents while closed, for a panel that is costly to render. */
    unmountOnClose?: boolean;
    children: ReactNode;
};

/**
 * A panel that slides out of the screen's edge, with the control that opens
 * it: a tab on the edge on wide screens, a plain button below `lg`, where
 * there is no margin to hold a tab and the panel covers the page.
 */
const SidePanel = ({
    side,
    open,
    onOpenChange,
    title,
    icon,
    closeLabel,
    actions,
    unmountOnClose = false,
    children,
}: Props) => {
    const { muiTheme } = useTheme();
    const isWideScreen = useMediaQuery(muiTheme.breakpoints.up('lg'));
    const prefersReducedMotion = useReducedMotion();
    const panelId = useId();
    const titleId = `${panelId}-title`;

    const triggerRef = useRef<HTMLButtonElement>(null);
    const collapseRef = useRef<HTMLButtonElement>(null);
    // A panel can also open by itself or from a card. Only its own trigger
    // moves focus into it.
    const openedByTrigger = useRef(false);
    const opener = useRef<HTMLElement | null>(null);
    const collapsedBy = useRef<'keyboard' | 'pointer' | null>(null);

    useLayoutEffect(() => {
        if (open) {
            const active = document.activeElement;
            opener.current =
                !openedByTrigger.current && active instanceof HTMLButtonElement
                    ? active
                    : null;
            return;
        }
        const how = collapsedBy.current;
        collapsedBy.current = null;
        openedByTrigger.current = false;
        // Below `lg` the modal gives focus back itself.
        if (!how || !isWideScreen) return;
        const target = opener.current?.isConnected
            ? opener.current
            : triggerRef.current;
        // The card that opened the panel may be scrolled away by now.
        target?.focus({ preventScroll: how === 'pointer' });
    }, [open]);

    const handleOpen = () => {
        openedByTrigger.current = true;
        onOpenChange(true);
    };

    const handleCollapse = (event: MouseEvent) => {
        // Enter and Space send a click with no click count.
        collapsedBy.current = event.detail === 0 ? 'keyboard' : 'pointer';
        onOpenChange(false);
    };

    const handleEntered = () => {
        if (openedByTrigger.current) {
            collapseRef.current?.focus({ preventScroll: true });
        }
    };

    const trigger = isWideScreen ? (
        !open && (
            <SidePanelTab
                ref={triggerRef}
                side={side}
                aria-expanded={false}
                onClick={handleOpen}
            >
                {icon}
                {title}
            </SidePanelTab>
        )
    ) : (
        <Button
            ref={triggerRef}
            variant="outlined"
            startIcon={icon}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={handleOpen}
        >
            <Box component="span" className="label">
                {title}
            </Box>
        </Button>
    );

    return (
        <>
            {trigger}
            <Drawer
                variant={isWideScreen ? 'persistent' : 'temporary'}
                anchor={side}
                open={open}
                onClose={() => onOpenChange(false)}
                ModalProps={{ keepMounted: !unmountOnClose }}
                sx={
                    isWideScreen
                        ? undefined
                        : // Above the app bar, which sits over a plain drawer.
                          { zIndex: (theme) => theme.zIndex.modal }
                }
                transitionDuration={prefersReducedMotion ? 0 : undefined}
                SlideProps={{
                    onEntered: handleEntered,
                    ...(unmountOnClose && {
                        mountOnEnter: true,
                        unmountOnExit: true,
                    }),
                }}
                PaperProps={{
                    id: panelId,
                    role: isWideScreen ? 'region' : 'dialog',
                    'aria-modal': isWideScreen ? undefined : true,
                    'aria-labelledby': titleId,
                    sx: panelPaper(side, isWideScreen),
                }}
            >
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1,
                        p: 2,
                        flexShrink: 0,
                    }}
                >
                    {icon}
                    <BoldTypography
                        id={titleId}
                        variant="h6"
                        component="h2"
                        sx={{ flex: 1, minWidth: 0 }}
                    >
                        {title}
                    </BoldTypography>
                    {actions}
                    <Tooltip title={closeLabel}>
                        <IconButton
                            ref={collapseRef}
                            size="small"
                            aria-label={closeLabel}
                            aria-expanded
                            aria-controls={panelId}
                            onClick={handleCollapse}
                        >
                            {side === 'left' ? (
                                <ChevronLeft />
                            ) : (
                                <ChevronRight />
                            )}
                        </IconButton>
                    </Tooltip>
                </Box>
                {children}
            </Drawer>
        </>
    );
};

export default SidePanel;
