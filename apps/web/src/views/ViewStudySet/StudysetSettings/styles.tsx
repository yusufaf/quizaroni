import { Dialog, DialogContent, TextField } from '@mui/material';
import styled from '@emotion/styled';
import { alpha } from '@mui/material/styles';

export const StyledDialog = styled(Dialog)({
    '& .MuiDialog-paper': {
        height: '32rem',
    },
});

export const StyledTextField = styled(TextField)({
    flex: 1,
    maxWidth: '15rem',
    '& .MuiInputBase-root': {
        height: '2.5rem',
    },
});

export const StyledDialogContent = styled(DialogContent)(({ theme }) => ({
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '2rem',
    [theme.breakpoints.down('sm')]: {
        gridTemplateColumns: 'minmax(0, 1fr)',
    },
    '&::-webkit-scrollbar': {
        width: '0.5rem',
    },
    '&::-webkit-scrollbar-thumb': {
        borderRadius: '0.25rem',
        background: theme.palette.grey[500],
    },
}));

export const CustomInputsContainer = styled('div')(({ theme }) => ({
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    marginTop: '0.5rem',
    marginLeft: '2rem',
    padding: '1rem',
    borderLeft: '0.1875rem solid',
    borderColor: alpha(theme.palette.primary.main, 0.3),
    backgroundColor: alpha(theme.palette.primary.main, 0.05),
    borderRadius: '0.25rem',
}));

export const CustomInputRow = styled('div')({
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
});
