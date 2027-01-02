import {
    Button,
    ButtonBase,
    Card,
    DialogActions,
    DialogContent,
    Paper,
    Select,
    styled,
    Tab,
    Tabs,
    Typography,
} from '@mui/material';
import { BasePage, FlexColumn } from 'styles/AppStyles';

// Below `md` the account card's own box goes away, so its picture and username
// can sit around the page title without a second copy of either.
export const ProfilePage = styled(BasePage)(({ theme }) => ({
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    gridTemplateRows: 'auto 1fr',
    gridTemplateAreas: '"title title" "card panel"',
    padding: '0 3rem 7rem 3rem',
    gap: '1.5rem 3rem',
    minHeight: 'calc(100vh - 10rem)',
    [theme.breakpoints.down('md')]: {
        gridTemplateRows: 'auto minmax(1.5rem, auto) 1fr',
        gridTemplateAreas: '"picture title" "picture username" "panel panel"',
        padding: '0 1rem 2rem 1rem',
        gap: '0 0.875rem',
    },
}));

export const ProfileContainer = styled(FlexColumn)(({ theme }) => ({
    alignItems: 'flex-start',
    gap: '1.25rem',
    borderRadius: '0.75rem',
    padding: '2rem',
    // Long German words otherwise push a narrow page sideways.
    overflowWrap: 'anywhere',
    [theme.breakpoints.down('md')]: {
        padding: 0,
    },
}));

export const ProfilePaper = styled(Paper)(({ theme }) => ({
    gridArea: 'panel',
    [theme.breakpoints.down('md')]: {
        marginTop: '0.75rem',
        background: 'none',
        boxShadow: 'none',
    },
}));

export const ProfileTabs = styled(Tabs)(({ theme }) => ({
    width: '100%',
    borderBottom: `1px solid ${theme.palette.divider}`,
}));

export const InfoChangeContainer = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
});

export const PasswordFieldsContainer = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
});

export const AccountViewContainer = styled(FlexColumn)({
    alignItems: 'flex-start',
    gap: '1rem',
    width: '100%',
    height: '100%',
});

export const ActionSection = styled(FlexColumn)({
    gap: '0.5rem',
    width: '100%',
    maxWidth: '20rem',
});

export const ActionHeader = styled('div')({
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
});

export const ActionSubmitButton = styled(Button)({
    width: 'fit-content',
    minWidth: '50%',
});

//#region ProfileCard

//#endregion

export const StyledProfileCard = styled(Card)(({ theme }) => ({
    gridArea: 'card',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    borderRadius: '0.75rem',
    padding: '2rem',
    [theme.breakpoints.down('md')]: {
        display: 'contents',
    },
}));

export const ProfilePictureButton = styled(ButtonBase)(({ theme }) => ({
    alignSelf: 'center',
    height: '10rem',
    width: '10rem',
    borderRadius: '50%',
    '&.Mui-focusVisible': {
        outline: `3px solid ${theme.palette.text.primary}`,
        outlineOffset: '2px',
    },
    [theme.breakpoints.down('md')]: {
        gridArea: 'picture',
        height: '3.5rem',
        width: '3.5rem',
    },
}));

export const ProfilePicture = styled('span')({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    width: '100%',
    background: 'grey',
    borderRadius: '50%',
    overflow: 'hidden',
    transition: 'opacity 0.2s ease',
    '&:hover': {
        opacity: 0.9,
    },
});

export const ProfilePictureImage = styled('img')({
    width: '100%',
    height: '100%',
    objectFit: 'cover',
});

export const UserInfoContainer = styled('div')(({ theme }) => ({
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    [theme.breakpoints.down('md')]: {
        display: 'none',
    },
}));

export const UsernameContainer = styled(UserInfoContainer)(({ theme }) => ({
    [theme.breakpoints.down('md')]: {
        display: 'block',
        gridArea: 'username',
        overflowWrap: 'anywhere',
    },
}));

export const UserInfoHeading = styled(Typography)({
    fontSize: '1.25rem',
    fontWeight: 'bold',
});

export const ChangePictureBadge = styled('span')(({ theme }) => ({
    position: 'absolute',
    bottom: '0rem',
    right: '0rem',
    display: 'flex',
    borderRadius: '50%',
    background: theme.palette.other.accentFill.main,
    color: theme.palette.other.accentFill.contrastText,
    padding: '0.5rem',
    boxShadow: '0 0.125rem 0.25rem rgba(0,0,0,0.2)',
    [theme.breakpoints.down('md')]: {
        padding: '0.125rem',
        right: '-0.25rem',
        '& svg': { fontSize: '1rem' },
    },
}));

export const ProfileTab = styled(Tab)(({ theme }) => ({
    color: theme.palette.text.primary,
    fontSize: '1rem',
    fontWeight: 'bold',
    textTransform: 'none',
}));

export const ActionColumn = styled(FlexColumn)({
    gap: '1rem',
});

export const DeleteDialogContent = styled(DialogContent)({
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
});

//#region CustomizationTab
export const SimpleSelect = styled(Select)(({ theme }) => ({
    height: '2.5rem',
    width: '10rem',
}));
//#endregion
