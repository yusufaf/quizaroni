import { createPortal } from 'react-dom';
import { Box, GlobalStyles } from '@mui/material';
import type { CreatedStudent } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { chunk, SLIP_LAYOUT, SLIPS_PER_PAGE } from './slipLayout';

const { pageMarginMm, columns, rows, slipWidthMm, slipHeightMm, gapMm } =
    SLIP_LAYOUT;

// Only the slips print; on screen they stay hidden.
const printStyles = (
    <GlobalStyles
        styles={{
            '@media screen': { '.qz-slips': { display: 'none' } },
            '@media print': {
                'html, body': { margin: 0, padding: 0 },
                'body > *:not(.qz-slips)': { display: 'none !important' },
                '.qz-slips': { display: 'block' },
            },
            '@page': { margin: `${pageMarginMm}mm` },
        }}
    />
);

const oneLine = {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
} as const;

type Props = {
    className: string;
    students: CreatedStudent[];
    signInUrl: string;
};

// Cut-out slips with each student's temporary sign-in, sized in mm so the
// grid matches slipLayout. Long names are clamped so a slip never spills
// into the next one.
const CredentialSlips = ({ className, students, signInUrl }: Props) => {
    const { t } = useTranslation();
    const pages = chunk(students, SLIPS_PER_PAGE);
    return createPortal(
        <div className="qz-slips">
            {printStyles}
            {pages.map((page, p) => (
                <Box
                    key={p}
                    sx={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${columns}, ${slipWidthMm}mm)`,
                        gridTemplateRows: `repeat(${rows}, ${slipHeightMm}mm)`,
                        gap: `${gapMm}mm`,
                        breakAfter: p < pages.length - 1 ? 'page' : 'auto',
                    }}
                >
                    {page.map((s) => (
                        <Box
                            key={s.userId}
                            data-testid="credential-slip"
                            sx={{
                                boxSizing: 'border-box',
                                overflow: 'hidden',
                                breakInside: 'avoid',
                                border: '0.3mm dashed #000',
                                padding: '3mm',
                                color: '#000',
                                backgroundColor: '#fff',
                                lineHeight: 1.2,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.5mm',
                                fontSize: '8pt',
                            }}
                        >
                            <Box sx={{ ...oneLine, fontSize: '9pt' }}>
                                {className}
                            </Box>
                            <Box
                                sx={{
                                    fontSize: '11pt',
                                    fontWeight: 700,
                                    display: '-webkit-box',
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: 'vertical',
                                    overflow: 'hidden',
                                    overflowWrap: 'anywhere',
                                }}
                            >
                                {s.name}
                            </Box>
                            <Box sx={{ ...oneLine, fontSize: '10pt' }}>
                                {t('classes.slips.username')}:{' '}
                                <strong>{s.username}</strong>
                            </Box>
                            <Box>{t('classes.slips.password')}</Box>
                            <Box
                                sx={{
                                    fontFamily: 'monospace',
                                    fontSize: '14pt',
                                }}
                            >
                                {s.password}
                            </Box>
                            <Box
                                sx={{
                                    overflowWrap: 'anywhere',
                                    display: '-webkit-box',
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: 'vertical',
                                    overflow: 'hidden',
                                }}
                            >
                                {t('classes.slips.signInAt')} {signInUrl}
                            </Box>
                            <Box>{t('classes.slips.changeNote')}</Box>
                        </Box>
                    ))}
                </Box>
            ))}
        </div>,
        document.body
    );
};

export default CredentialSlips;
