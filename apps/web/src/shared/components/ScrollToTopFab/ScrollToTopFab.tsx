import { useCallback } from 'react';
import { Box, Zoom, Fab } from '@mui/material';
import { ArrowUpward } from '@mui/icons-material';
import useScrollTrigger from '@mui/material/useScrollTrigger';
import { useTranslation } from 'react-i18next';
import { scrollBehavior } from 'shared/utilities/scrollBehavior';

type Props = {
    /** Sit in the page's empty side margin on wide screens. */
    inGutter?: boolean;
};

const ScrollToTopFab = ({ inGutter = false }: Props) => {
    const { t } = useTranslation();
    // Use `window` instead of `body` as `document` will be `undefined` when the
    // hooks first runs. By default, useScrollTrigger will attach itself to `window`.
    const trigger = useScrollTrigger({
        // Number of pixels needed to scroll to toggle `trigger` to `true`.
        threshold: 100,
    });
    const scrollToTop = useCallback(() => {
        window.scrollTo({ top: 0, behavior: scrollBehavior() });
    }, []);
    return (
        <Zoom in={trigger}>
            <Box
                role="presentation"
                // Place the button in the bottom right corner, clearing the
                // fixed mobile bottom nav + home indicator, and the footer on
                // pages that track it (useFooterOverlap).
                sx={{
                    position: 'fixed',
                    bottom: 'calc(max(var(--bottom-nav-offset), var(--footer-overlap, 0px)) + 2rem)',
                    right: {
                        xs: 'max(2rem, env(safe-area-inset-right, 0px))',
                        ...(inGutter && { lg: '0.75rem' }),
                    },
                    zIndex: (theme) => theme.zIndex.fab,
                }}
            >
                <Fab
                    onClick={scrollToTop}
                    color="primary"
                    size="small"
                    aria-label={t('nav.scrollToTop')}
                    title={t('nav.scrollToTop')}
                >
                    <ArrowUpward fontSize="medium" />
                </Fab>
            </Box>
        </Zoom>
    );
};

export default ScrollToTopFab;
