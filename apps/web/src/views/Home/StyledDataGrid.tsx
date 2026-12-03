import styled from '@emotion/styled';
import { DataGrid } from '@mui/x-data-grid';

/* MUI DataGrid View */
export const StyledDataGrid = styled(DataGrid)({
    '& .MuiDataGrid-virtualScroller::-webkit-scrollbar': {
        height: '0.5rem',
        width: '0.5rem',
    },
    '& .MuiDataGrid-virtualScroller::-webkit-scrollbar-thumb': {
        backgroundColor: '#888',
        borderRadius: '0.5rem',
    },
    '& .MuiDataGrid-virtualScroller::-webkit-scrollbar-thumb:hover': {
        background: '#555',
    },
    '& .favorited-cell': {
        justifyContent: 'center',
    },
});
