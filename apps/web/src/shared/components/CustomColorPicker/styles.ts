import styled from '@emotion/styled';
import { FlexColumn } from 'styles/AppStyles';

export const ExtraPickerContainer = styled(FlexColumn)(({ theme }) => ({
    borderLeft: `1px solid ${theme.palette.divider}`,
}));
