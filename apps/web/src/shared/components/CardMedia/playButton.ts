import { styled } from '@mui/material/styles';

export const Item = styled('div')({
    display: 'flex',
    alignItems: 'center',
});

// Takes the text's own color, which is readable on every card face.
export const PlayButton = styled('button')({
    font: 'inherit',
    color: 'inherit',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.25rem',
    minWidth: '2.75rem',
    height: '2.75rem',
    padding: '0 0.5rem',
    background: 'none',
    border: '0.125rem solid currentColor',
    borderRadius: '1.375rem',
    cursor: 'pointer',
    '&:focus-visible': {
        outline: '0.1875rem solid currentColor',
        outlineOffset: '0.125rem',
    },
});
