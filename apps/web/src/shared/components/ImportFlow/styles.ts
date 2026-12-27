import { Box, Paper } from '@mui/material/';
import { styled } from '@mui/system';
import { alpha } from '@mui/material/styles';

export const EditorContainer = styled(Box)({
    // Contains the VisuallyHidden status region.
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
});

export const EditorHeader = styled(Box)({
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '0.75rem',
});

export const ActionsRow = styled(Box)({
    display: 'flex',
    gap: '0.5rem',
    alignItems: 'center',
});

export const StyledTextarea = styled('textarea')<{
    hasError: boolean;
    isDragging: boolean;
}>(({ theme, hasError, isDragging }) => ({
    width: '100%',
    minHeight: '18rem',
    padding: '1rem',
    fontFamily:
        '"Fira Code", "Cascadia Code", "JetBrains Mono", "Consolas", monospace',
    fontSize: '0.875rem',
    lineHeight: '1.5',
    tabSize: 4,
    backgroundColor: theme.palette.other.codeBg,
    color: theme.palette.other.codeFg,
    border: `2px dashed ${
        isDragging
            ? theme.palette.primary.main
            : hasError
              ? theme.palette.error.main
              : theme.palette.divider
    }`,
    borderRadius: '0.5rem',
    outline: 'none',
    resize: 'vertical',
    transition: 'border-color 0.2s ease, background-color 0.2s ease',
    '&:focus': {
        borderColor: hasError
            ? theme.palette.error.main
            : isDragging
              ? theme.palette.primary.main
              : theme.palette.primary.main,
        boxShadow: `0 0 0 2px ${alpha(
            hasError ? theme.palette.error.main : theme.palette.primary.main,
            0.2
        )}`,
    },
    '&::selection': {
        backgroundColor: alpha(theme.palette.primary.main, 0.267),
    },
}));

export const DropOverlay = styled(Paper)(({ theme }) => ({
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: alpha(theme.palette.other.codeBg, 0.95),
    borderRadius: '0.5rem',
    pointerEvents: 'none',
    zIndex: 10,
    animation: 'pulse 1.5s ease-in-out infinite',
    '@keyframes pulse': {
        '0%, 100%': {
            backgroundColor: alpha(theme.palette.other.codeBg, 0.95),
        },
        '50%': {
            backgroundColor:
                theme.palette.mode === 'dark'
                    ? 'rgba(25, 118, 210, 0.15)'
                    : 'rgba(25, 118, 210, 0.08)',
        },
    },
    '@media (prefers-reduced-motion: reduce)': {
        animation: 'none',
    },
}));

// Stands in for the dialog's action bar when the flow sits on a page.
export const PageActions = styled(Box)({
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '0.5rem',
    marginTop: '1rem',
});
