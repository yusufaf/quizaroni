import { AddCircleOutline } from '@mui/icons-material';
import {
    Button,
    Card,
    IconButton,
    MenuItem,
    Paper,
    Select,
    TextField,
    Typography,
} from '@mui/material';
import { styled } from '@mui/system';
import { alpha } from '@mui/material/styles';
import { BasePage, FlexColumn, SimpleFlexContainer } from 'styles/AppStyles';

export const CreateSetPage = styled(BasePage)(({ theme }) => ({
    marginTop: '0',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: '2rem',
    // Fluid horizontal padding: tight on small screens, growing on wide ones to
    // keep a readable content width (replaces the fixed 20rem gutter).
    padding: '1rem',
    [theme.breakpoints.up('sm')]: {
        padding: '1.5rem 2rem',
    },
    [theme.breakpoints.up('md')]: {
        padding: '2rem 3rem',
    },
    [theme.breakpoints.up('lg')]: {
        padding: '2rem clamp(3rem, 10vw, 18rem)',
    },
}));

export const CreateSetPaper = styled(Paper)({});

export const HeaderContainer = styled('div')(({ theme }) => ({
    height: 'fit-content',
    padding: '1.25rem',
    borderRadius: '0.75rem',
    display: 'grid',
    // Stack the form and the save/advanced controls on narrow screens; place
    // them side by side once there is room.
    gridTemplateColumns: '1fr',
    gap: '1.5rem',
    overflow: 'hidden',
    [theme.breakpoints.up('md')]: {
        gridTemplateColumns: '2fr 1fr',
        gap: '1rem',
    },
}));

export const HeaderLeft = styled(FlexColumn)({
    gap: '1.25rem',
    minWidth: 0,
});

export const BackToViewButton = styled(Button)({
    width: 'fit-content',
});

export const HeaderRight = styled(FlexColumn)({
    gap: '1rem',
    minWidth: 0,
});

export const CreateSetInputsContainer = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
    position: 'relative',
});

export const TitleInput = styled(TextField)({
    width: '100%',
    maxWidth: '40rem',
});

export const DescriptionInput = styled(TextField)(({ theme }) => ({
    width: '100%',
    maxWidth: '40rem',
    '& .MuiInputBase-input::-webkit-scrollbar': {
        width: '0.5rem',
    },
    '& .MuiInputBase-input::-webkit-scrollbar-thumb': {
        background: theme.palette.grey[500],
        borderRadius: '0.25rem',
    },
}));

export const LabelInputContainer = styled(SimpleFlexContainer)({
    gap: '1rem',
});

export const LabelInput = styled(TextField)({
    width: '18rem',
});

export const AdvancedSection = styled(FlexColumn)({});

export const BlankInputsContainer = styled(SimpleFlexContainer)({
    gap: '0.75rem',
});

export const BlankInputsField = styled(TextField)({
    width: '5rem',
});

export const LabelSelect = styled(Select)({
    width: '10rem',
});

export const LabelMenuItem = styled(MenuItem)({
    width: '10rem',
});

/* ==== Set Modification Buttons ==== */
export const SetModificationsContainer = styled(SimpleFlexContainer)({
    gap: '1.5rem',
    alignSelf: 'flex-end',
});

export const KeysToPressContainer = styled('div')({
    marginLeft: '1rem',
});

/* ==== New Card Styled Components ====  */
export const NewCard = styled(Card)(({ theme }) => ({
    padding: '1.25rem 0 2rem 0',
    borderRadius: '0.75rem',
    overflow: 'unset',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    width: '100%',
    transition: 'all 0.2s ease',
    boxShadow: `0 0.25rem 0.75rem ${alpha(theme.palette.primary.main, 0.15)}`,
    '&:hover': {
        boxShadow: `0 0.375rem 1rem ${alpha(theme.palette.primary.main, 0.25)}`,
    },
}));

export const AddCardButton = styled(Button)({
    display: 'flex',
    gap: '0.5rem',
    fontWeight: 'bold',
    fontSize: '1rem',
});

export const AddCardIcon = styled(AddCircleOutline)({
    fontSize: '1.5rem',
});

export const NewCardInputs = styled('div')({
    position: 'relative',
});

export const NewCardInputField = styled(TextField)(({ theme }) => ({
    width: '100%',
    '& .MuiInputBase-input::-webkit-scrollbar': {
        width: '0.5rem',
    },
    '& .MuiInputBase-input::-webkit-scrollbar-thumb': {
        background: theme.palette.grey[500],
        borderRadius: '0.25rem',
    },
}));

export const NewCardHeader = styled('div')({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
});

export const CardActions = styled(SimpleFlexContainer)({
    position: 'relative',
    gap: '0.25rem',
    // Lines the last icon, not its button's padding, up with the fields.
    marginRight: '-0.5rem',
});

export const BottomActions = styled(SimpleFlexContainer)({
    position: 'absolute',
    // Centers the button on the card's bottom edge.
    top: 'calc(100% + 2rem)',
    left: '50%',
    transform: 'translate(-50%, -50%)',
});

export const AddCardBelowButton = styled(IconButton)(({ theme }) => ({
    backgroundColor: theme.palette.other.accentFill.main,
    color: theme.palette.other.accentFill.contrastText,
    '&:hover': {
        backgroundColor: theme.palette.other.accentFill.hover,
    },
}));

export const NewCardLabel = styled(Typography)(({ theme }) => ({
    color: theme.palette.primary.main,
})) as typeof Typography;

export const NewCardFieldHeader = styled(SimpleFlexContainer)({
    gap: '0.25rem',
    // Lines the last icon, not its button's padding, up with the field.
    marginRight: '-0.3125rem',
    '& > :first-child': { marginRight: 'auto' },
});

export const NewCardTerm = styled(FlexColumn)(({ theme }) => ({
    // Not 0 when stacked: it would then be the height, and hide the fields.
    flex: '1 1 auto',
    gap: '0.5rem',
    minWidth: '0',
    overflow: 'hidden',
    [theme.breakpoints.up('sm')]: { flexBasis: 0 },
}));

export const NewCardDefinition = styled(NewCardTerm)(({ theme }) => ({
    [theme.breakpoints.down('sm')]: {
        paddingTop: '1.25rem',
        borderTop: `1px solid ${theme.palette.divider}`,
    },
}));

export const NewCardRow = styled('div')(({ theme }) => ({
    display: 'flex',
    // Stack term and definition on narrow screens; side by side once there's
    // room. Stacked, the definition's top border divides them.
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: '1.25rem',
    padding: '0 1.5rem',
    position: 'relative',
    [theme.breakpoints.up('sm')]: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: '2rem',
        '&::after': {
            content: '""',
            position: 'absolute',
            left: '50%',
            top: '0',
            bottom: '0',
            width: '1px',
            backgroundColor: theme.palette.divider,
            transform: 'translateX(-50%)',
        },
    },
}));

export const ExtraPickerContainer = styled(FlexColumn)(({ theme }) => ({
    background: theme.palette.background.paper,
    border: `0.125rem solid ${theme.palette.divider}`,
    display: 'flex',
    flexDirection: 'column',
}));

export const ExtraPickerButton = styled(IconButton)({
    height: 'fit-content',
});
