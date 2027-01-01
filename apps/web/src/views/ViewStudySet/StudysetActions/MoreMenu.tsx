import {
    ContentCopyRounded,
    Delete,
    Download,
    EditNotifications,
    MergeType,
    Print,
    Public,
    RestartAlt,
    Settings,
} from '@mui/icons-material';
import {
    Divider,
    ListItemIcon,
    ListItemText,
    Menu,
    MenuItem,
} from '@mui/material';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type Props = {
    id: string;
    anchorEl: Element | null;
    open: boolean;
    onClose: () => void;
    // Whether the page has no room for the Print button.
    showPrint: boolean;
    // Whether the set has loaded: some actions need it.
    hasSet: boolean;
    // Whether the server lets users publish to Explore (QZ_PUBLISH).
    canPublish: boolean;
    isPublic: boolean;
    onPrint: () => void;
    onDownload: () => void;
    onDuplicate: () => void;
    onCombine: () => void;
    onNotifications: () => void;
    onSettings: () => void;
    onPublish: () => void;
    onResetProgress: () => void;
    onDelete: () => void;
};

/** The set's less common actions. */
const MoreMenu = ({
    id,
    anchorEl,
    open,
    onClose,
    showPrint,
    hasSet,
    canPublish,
    isPublic,
    onPrint,
    onDownload,
    onDuplicate,
    onCombine,
    onNotifications,
    onSettings,
    onPublish,
    onResetProgress,
    onDelete,
}: Props) => {
    const { t } = useTranslation();

    const item = (label: string, icon: ReactNode, action: () => void) => (
        <MenuItem
            key={label}
            onClick={() => {
                onClose();
                action();
            }}
            sx={{ minHeight: '2.75rem' }}
        >
            <ListItemIcon sx={{ color: 'inherit' }}>{icon}</ListItemIcon>
            <ListItemText>{label}</ListItemText>
        </MenuItem>
    );

    return (
        <Menu
            id={id}
            open={open}
            onClose={onClose}
            anchorEl={anchorEl}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            slotProps={{ paper: { sx: { mt: '0.5rem' } } }}
        >
            {showPrint && item(t('actions.print'), <Print />, onPrint)}
            {item(t('actions.download'), <Download />, onDownload)}
            {hasSet &&
                item(
                    t('actions.duplicateStudySet'),
                    <ContentCopyRounded />,
                    onDuplicate
                )}
            {item(t('actions.combineStudySets'), <MergeType />, onCombine)}
            {item(
                t('actions.manageNotifications'),
                <EditNotifications />,
                onNotifications
            )}
            {item(t('actions.studySetSettings'), <Settings />, onSettings)}
            {canPublish &&
                item(
                    t(isPublic ? 'publish.menuManage' : 'publish.menuPublish'),
                    <Public />,
                    onPublish
                )}
            {hasSet && <Divider />}
            {hasSet &&
                item(
                    t('viewStudySet.resetProgress.menuItem'),
                    <RestartAlt />,
                    onResetProgress
                )}
            {hasSet && item(t('actions.deleteStudySet'), <Delete />, onDelete)}
        </Menu>
    );
};

export default MoreMenu;
