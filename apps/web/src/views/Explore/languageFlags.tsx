import type { ReactNode } from 'react';
import { styled } from '@mui/material/styles';

// Without the outline, white stripes vanish on light themes and black ones on
// dark themes.
const Flag = styled('svg')(({ theme }) => ({
    display: 'block',
    width: '1.5rem',
    height: '1rem',
    outline: `0.0625rem solid ${theme.palette.text.secondary}`,
}));

/**
 * The flag for each language, by its base code. The first path fills the whole
 * flag and the rest paint over it, so no gap shows between stripes.
 */
const FLAGS: Partial<Record<string, ReactNode>> = {
    fr: (
        <>
            <path fill="#fff" d="M0 0h9v6H0z" />
            <path fill="#000091" d="M0 0h3v6H0z" />
            <path fill="#E1000F" d="M6 0h3v6H6z" />
        </>
    ),
    de: (
        <>
            <path fill="#D00" d="M0 0h9v6H0z" />
            <path fill="#000" d="M0 0h9v2H0z" />
            <path fill="#FFCC00" d="M0 4h9v2H0z" />
        </>
    ),
    it: (
        <>
            <path fill="#F4F5F0" d="M0 0h9v6H0z" />
            <path fill="#008C45" d="M0 0h3v6H0z" />
            <path fill="#CD212A" d="M6 0h3v6H6z" />
        </>
    ),
    es: (
        <>
            <path fill="#AA151B" d="M0 0h9v6H0z" />
            <path fill="#F1BF00" d="M0 1.5h9v3H0z" />
        </>
    ),
};

/**
 * A function, not a component: a button given an element leaves room for it,
 * even if it draws nothing.
 */
export const languageFlag = (tag = ''): ReactNode => {
    const stripes = FLAGS[(tag.split('-')[0] ?? '').toLowerCase()];
    return (
        stripes && (
            <Flag viewBox="0 0 9 6" aria-hidden focusable="false">
                {stripes}
            </Flag>
        )
    );
};
