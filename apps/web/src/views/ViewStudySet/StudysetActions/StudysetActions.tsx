import { Edit, MoreHoriz, Print, Share } from '@mui/icons-material';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { STUDYSET_CONFIRM_DIALOGS, VIEW_SET_DIALOGS } from 'shared/constants';
import { Studyset } from 'shared/types';
import { usePublishEnabled } from 'state/api/publishAPI';
import { useGlobalStore } from 'state/stores/global';
import { useViewSetsStore } from 'state/stores/viewSets';
import PublishDialog from '../PublishDialog/PublishDialog';
import ShareDialog from '../ShareDialog/ShareDialog';
import { ActionButton, ActionButtons } from '../styles';
import MoreMenu from './MoreMenu';

type Props = {
    selectedStudyset: Studyset | undefined;
};

const StudysetActions = ({ selectedStudyset }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { id: studySetUUID } = useParams();

    const { showConfirmDialog, setConfirmDialogProps } = useGlobalStore();
    const { selectedDialog, setSelectedDialog } = useViewSetsStore();

    const [showPublishDialog, setShowPublishDialog] = useState(false);
    const menuId = useId();
    const moreRef = useRef<HTMLButtonElement>(null);
    const printRef = useRef<HTMLButtonElement>(null);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isPrintInMenu, setIsPrintInMenu] = useState(false);

    // Empty while the set loads.
    const hasSet = !!selectedStudyset?.studysetUUID;
    const publishEnabled = usePublishEnabled();
    const canPublish = publishEnabled === true && hasSet;

    const openMenu = () => {
        // The menu opens outside the page's container, so it can't use the
        // container query that hides the button.
        setIsPrintInMenu(
            !!printRef.current &&
                getComputedStyle(printRef.current).display === 'none'
        );
        setIsMenuOpen(true);
    };

    const handleConfirmAction = (action: string) => {
        if (!selectedStudyset) return;
        showConfirmDialog({ type: action, studysets: [selectedStudyset] });
    };

    const handleResetProgress = () => {
        if (!selectedStudyset?.studysetUUID) return;
        setConfirmDialogProps({
            open: true,
            type: STUDYSET_CONFIRM_DIALOGS.RESET_PROGRESS,
            title: t('viewStudySet.resetProgress.title', {
                title: selectedStudyset.title,
            }),
            dialogMessage: t('viewStudySet.resetProgress.message'),
            confirmButtonText: t('viewStudySet.resetProgress.confirm'),
            props: { studysetUUID: selectedStudyset.studysetUUID },
        });
    };

    const handlePrint = () => setSelectedDialog(VIEW_SET_DIALOGS.PRINT);

    return (
        <>
            <ActionButtons>
                <ActionButton
                    variant="outlined"
                    startIcon={<Edit />}
                    onClick={() => navigate(`/edit/${studySetUUID}`)}
                >
                    {t('actions.edit')}
                </ActionButton>
                <ActionButton
                    variant="outlined"
                    startIcon={<Share />}
                    onClick={() => setSelectedDialog(VIEW_SET_DIALOGS.SHARE)}
                >
                    {t('actions.share')}
                </ActionButton>
                <ActionButton
                    ref={printRef}
                    className="wide-only"
                    variant="outlined"
                    startIcon={<Print />}
                    onClick={handlePrint}
                >
                    {t('actions.print')}
                </ActionButton>
                <ActionButton
                    ref={moreRef}
                    variant="outlined"
                    aria-label={t('actions.more')}
                    aria-haspopup="menu"
                    aria-expanded={isMenuOpen}
                    aria-controls={isMenuOpen ? menuId : undefined}
                    onClick={openMenu}
                >
                    <MoreHoriz fontSize="small" />
                    <span className="wide-only">{t('actions.more')}</span>
                </ActionButton>
            </ActionButtons>
            <MoreMenu
                id={menuId}
                anchorEl={moreRef.current}
                open={isMenuOpen}
                onClose={() => setIsMenuOpen(false)}
                showPrint={isPrintInMenu}
                hasSet={hasSet}
                canPublish={canPublish}
                isPublic={!!selectedStudyset?.metadata?.publiclyViewable}
                onPrint={handlePrint}
                onDownload={() => setSelectedDialog(VIEW_SET_DIALOGS.DOWNLOAD)}
                onDuplicate={() =>
                    handleConfirmAction(STUDYSET_CONFIRM_DIALOGS.DUPLICATE)
                }
                onCombine={() => navigate(`/combine/${studySetUUID}`)}
                onNotifications={() =>
                    setSelectedDialog(VIEW_SET_DIALOGS.NOTIFICATIONS)
                }
                onSettings={() => setSelectedDialog(VIEW_SET_DIALOGS.SETTINGS)}
                onPublish={() => setShowPublishDialog(true)}
                onResetProgress={handleResetProgress}
                onDelete={() =>
                    handleConfirmAction(STUDYSET_CONFIRM_DIALOGS.DELETE)
                }
            />
            {canPublish && selectedStudyset && (
                <PublishDialog
                    open={showPublishDialog}
                    onClose={() => setShowPublishDialog(false)}
                    studyset={selectedStudyset}
                />
            )}
            <ShareDialog
                open={selectedDialog === VIEW_SET_DIALOGS.SHARE}
                onClose={() => setSelectedDialog('')}
                studyset={selectedStudyset}
                publishEnabled={publishEnabled}
                onOpenPublish={
                    canPublish
                        ? () => {
                              setSelectedDialog('');
                              setShowPublishDialog(true);
                          }
                        : undefined
                }
            />
        </>
    );
};

export default StudysetActions;
