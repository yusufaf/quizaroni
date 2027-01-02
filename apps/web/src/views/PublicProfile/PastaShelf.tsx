import { Box, useTheme } from '@mui/material';
import { PASTA_GOLD } from 'shared/theme/pasta';

const wave = (fill: string, line: string) =>
    `url("data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="20" viewBox="0 0 48 20" preserveAspectRatio="none"><path d="M0 1H48V13C36 13 36 18 24 18S12 13 0 13Z" fill="${fill}"/><path d="M-1 1H49M-1 13H0C12 13 12 18 24 18S36 13 48 13H49" fill="none" stroke="${line}" stroke-width="2"/></svg>`
    )}")`;

/** The lasagna edge the trophy case stands on. Decoration only. */
const PastaShelf = () => {
    const { palette } = useTheme();
    const line = palette.text.primary;
    const fill = palette.other.highContrast
        ? palette.background.paper
        : PASTA_GOLD;
    const end = {
        content: '""',
        position: 'absolute',
        top: 0,
        width: '2px',
        height: '14px',
        background: line,
    } as const;

    return (
        <Box
            aria-hidden="true"
            sx={{
                position: 'relative',
                height: '20px',
                backgroundImage: wave(fill, line),
                backgroundSize: '48px 20px',
                // Stretches the waves a little so they end at a whole one.
                backgroundRepeat: 'round no-repeat',
                '&::before': { ...end, left: 0 },
                '&::after': { ...end, right: 0 },
            }}
        />
    );
};

export default PastaShelf;
