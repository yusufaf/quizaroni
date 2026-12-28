import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GlobalStyles } from '@mui/material';

type Props = { pageMarginMm: number; children: ReactNode };

// Prints its children instead of the app; on screen they stay hidden. Mount
// one at a time: two would print together. The resets are !important because
// an open dialog sets inline padding and overflow on body, and the theme an
// inline background on html.
const PrintOnly = ({ pageMarginMm, children }: Props) =>
    createPortal(
        <div className="qz-print-only">
            <GlobalStyles
                styles={{
                    '@media screen': { '.qz-print-only': { display: 'none' } },
                    '@media print': {
                        'html, body': {
                            margin: '0 !important',
                            padding: '0 !important',
                            overflow: 'visible !important',
                            background: '#fff !important',
                            colorScheme: 'light !important',
                        },
                        'body > *:not(.qz-print-only)': {
                            display: 'none !important',
                        },
                        '.qz-print-only': { display: 'block' },
                    },
                    '@page': { margin: `${pageMarginMm}mm` },
                }}
            />
            {children}
        </div>,
        document.body
    );

export default PrintOnly;
