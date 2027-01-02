import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Menu, MenuItem } from '@mui/material/';
import { useSession } from 'shared/auth/session/SessionProvider';
import { useTheme } from 'theme/useTheme';
import { styled } from '@mui/system';
import { useGlobalStore } from 'state/stores/global';
import { useFeedbackEnabled } from 'state/api/feedbackAPI';
import {
    docsLinkProps,
    docsUrl,
    NewTabHint,
} from 'shared/components/DocsLink/DocsLink';

const ProfileDropdown = (props) => {
    const { dropdownRef, showDropdown, onClose } = props;
    const { muiTheme } = useTheme();

    const { setFeedbackDialogOpen } = useGlobalStore();
    const { t } = useTranslation('admin');
    const { t: tCommon } = useTranslation();
    const { user } = useSession();
    const isAdmin = user?.role === 'admin';
    const feedbackEnabled = useFeedbackEnabled();

    const StyledProfileLink = styled(Link)({
        textDecoration: 'none',
        color: muiTheme.palette.text.primary,
    });

    const openFeedbackDialog = () => {
        onClose();
        setFeedbackDialogOpen(true);
    };

    return (
        <Menu
            open={showDropdown}
            onClose={onClose}
            anchorEl={dropdownRef.current}
        >
            <MenuItem
                component={Link}
                to="/settings"
                onClick={onClose}
                sx={{
                    color: 'text.primary',
                    textDecoration: 'none',
                }}
            >
                {tCommon('nav.settings')}
            </MenuItem>
            {isAdmin && (
                <MenuItem
                    component={Link}
                    to="/admin"
                    onClick={onClose}
                    sx={{
                        color: 'text.primary',
                        textDecoration: 'none',
                    }}
                >
                    {t('menuItem')}
                </MenuItem>
            )}
            {feedbackEnabled && (
                <MenuItem onClick={openFeedbackDialog}>
                    {tCommon('nav.feedback')}
                </MenuItem>
            )}
            <MenuItem
                component="a"
                href={docsUrl()}
                {...docsLinkProps}
                onClick={onClose}
            >
                <span>
                    {tCommon('nav.docs')}
                    <NewTabHint />
                </span>
            </MenuItem>
            <MenuItem
                component="a"
                href={docsUrl('/whats-new/')}
                {...docsLinkProps}
                onClick={onClose}
            >
                <span>
                    {tCommon('nav.whatsNew')}
                    <NewTabHint />
                </span>
            </MenuItem>
        </Menu>
    );
};

export default ProfileDropdown;
