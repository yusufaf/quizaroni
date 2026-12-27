import { lazy, Suspense } from 'react';
import Footer from 'views/Footer/Footer';
import NavBar from 'views/NavBar/NavBar';
import MobileBottomNav from 'views/NavBar/MobileBottomNav';
import { useTheme } from 'shared/theme/useTheme';
import { ThemeSync } from 'shared/theme/ThemeSync';
import AppRoutes from './AppRoutes';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { useGlobalStore } from 'state/stores/global';
import LoadingIndicator from 'shared/components/LoadingIndicator/LoadingIndicator';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from 'state/queryClient';
import { AppWrapper } from 'styles/AppStyles';
import { useLocation } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ShortcutProvider } from 'shared/keyboard/ShortcutRegistry';
import { useGlobalKeyListener } from 'shared/keyboard/useGlobalKeyListener';
import { ShortcutHelpModal } from 'shared/keyboard/ShortcutHelpModal';
import { NavShortcuts } from 'shared/keyboard/NavShortcuts';
import { isStudyRoute } from 'shared/utilities/routes';
import AppMain from 'shared/components/AppMain/AppMain';
import SkipLink from 'shared/components/SkipLink/SkipLink';
import PwaUpdateToast from 'shared/components/PwaUpdateToast/PwaUpdateToast';
import InstallAppPrompt from 'shared/components/InstallAppPrompt/InstallAppPrompt';
import MountOnFirstOpen from 'shared/components/MountOnFirstOpen/MountOnFirstOpen';
import RouteErrorBoundary from 'shared/components/ErrorBoundary/RouteErrorBoundary';

// The sync engine and gamification store pull in the local database (Dexie),
// which the landing page doesn't need for its first paint.
const GlobalSyncInitializer = lazy(() =>
    import('state/local/components/GlobalSyncInitializer').then((m) => ({
        default: m.GlobalSyncInitializer,
    }))
);
const GamificationSyncInitializer = lazy(() =>
    import('state/local/components/GamificationSyncInitializer').then((m) => ({
        default: m.GamificationSyncInitializer,
    }))
);

// Out of the entry chunk: the landing page never opens these.
const FeedbackDialog = lazy(
    () => import('shared/components/FeedbackDialog/FeedbackDialog')
);
const GlobalConfirmDialog = lazy(
    () => import('shared/components/GlobalConfirmDialog/GlobalConfirmDialog')
);
const ManageLabelsDialog = lazy(
    () => import('shared/components/ManageLabelsDialog/ManageLabelsDialog')
);
const LogoutConfirmDialog = lazy(
    () => import('shared/components/LogoutConfirmDialog/LogoutConfirmDialog')
);

const ShortcutLayer = () => {
    useGlobalKeyListener();
    const location = useLocation();
    return (
        <>
            {!isStudyRoute(location.pathname) && <NavShortcuts />}
            <ShortcutHelpModal />
        </>
    );
};

const App = () => {
    const { theme } = useTheme();

    const {
        loadingActions,
        feedbackDialogOpen,
        confirmDialogProps,
        labelsDialogProps,
        logoutConfirmOpen,
    } = useGlobalStore();

    return (
        <MotionConfig reducedMotion="user">
            <QueryClientProvider client={queryClient}>
                <ThemeSync />
                <ShortcutProvider>
                    <Suspense fallback={null}>
                        <GlobalSyncInitializer enableSync={true} />
                        <GamificationSyncInitializer />
                    </Suspense>
                    <AppWrapper>
                        <SkipLink />
                        <NavBar />
                        {loadingActions.length > 0 && <LoadingIndicator />}
                        <AppMain>
                            <RouteErrorBoundary>
                                <AppRoutes />
                            </RouteErrorBoundary>
                        </AppMain>
                        <Footer />
                        <MobileBottomNav />
                    </AppWrapper>
                    <MountOnFirstOpen open={feedbackDialogOpen}>
                        <FeedbackDialog />
                    </MountOnFirstOpen>
                    <ToastContainer theme={theme} />
                    <PwaUpdateToast />
                    <InstallAppPrompt />
                    <MountOnFirstOpen open={!!confirmDialogProps?.open}>
                        <GlobalConfirmDialog />
                    </MountOnFirstOpen>
                    <MountOnFirstOpen open={!!labelsDialogProps?.open}>
                        <ManageLabelsDialog />
                    </MountOnFirstOpen>
                    <MountOnFirstOpen open={logoutConfirmOpen}>
                        <LogoutConfirmDialog />
                    </MountOnFirstOpen>
                    <ShortcutLayer />
                </ShortcutProvider>
            </QueryClientProvider>
        </MotionConfig>
    );
};

export default App;
