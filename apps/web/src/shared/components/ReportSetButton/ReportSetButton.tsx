import { lazy, useState } from 'react';
import { Flag, OutlinedFlag } from '@mui/icons-material';
import { Button, Tooltip } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useAuth } from 'shared/auth/useAuth';
import MountOnFirstOpen from 'shared/components/MountOnFirstOpen/MountOnFirstOpen';
import { TileAction } from 'views/Explore/ExploreStyles';

const ReportSetDialog = lazy(() => import('./ReportSetDialog'));

type Props = {
    studysetUUID: string;
    title: string;
    variant: 'text' | 'icon';
};

/**
 * Reports someone else's public set to the instance admin (#570). A
 * logged-out visitor is sent to login and back to the set. Never `disabled`,
 * so the focus that returns from the dialog has somewhere to land.
 */
const ReportSetButton = ({ studysetUUID, title, variant }: Props) => {
    const { t } = useTranslation();
    const { isAuthenticated } = useAuth();
    const [open, setOpen] = useState(false);
    const [reported, setReported] = useState(false);

    if (!isAuthenticated) {
        const loginProps = {
            component: RouterLink,
            to: '/login',
            state: { from: `/view/${studysetUUID}` },
        };
        return variant === 'icon' ? (
            <Tooltip title={t('report.action')}>
                <TileAction
                    size="small"
                    {...loginProps}
                    aria-label={t('report.cardLabel', { title })}
                >
                    <OutlinedFlag fontSize="small" />
                </TileAction>
            </Tooltip>
        ) : (
            <Button
                size="small"
                color="inherit"
                startIcon={<OutlinedFlag />}
                {...loginProps}
            >
                {t('report.action')}
            </Button>
        );
    }

    const actionProps = {
        onClick: () => {
            // aria-disabled doesn't block clicks.
            if (!reported) setOpen(true);
        },
        'aria-disabled': reported || undefined,
    };
    const label = t(reported ? 'report.reported' : 'report.action');
    const Icon = reported ? Flag : OutlinedFlag;

    return (
        <>
            {variant === 'icon' ? (
                <Tooltip title={label}>
                    <TileAction
                        size="small"
                        {...actionProps}
                        aria-label={t(
                            reported
                                ? 'report.reportedCardLabel'
                                : 'report.cardLabel',
                            { title }
                        )}
                    >
                        <Icon fontSize="small" />
                    </TileAction>
                </Tooltip>
            ) : (
                <Button
                    size="small"
                    color="inherit"
                    startIcon={<Icon />}
                    {...actionProps}
                >
                    {label}
                </Button>
            )}
            <MountOnFirstOpen open={open}>
                <ReportSetDialog
                    open={open}
                    studysetUUID={studysetUUID}
                    onClose={() => setOpen(false)}
                    onReported={() => setReported(true)}
                />
            </MountOnFirstOpen>
        </>
    );
};

export default ReportSetButton;
