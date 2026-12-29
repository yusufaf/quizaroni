// Replaces the fail-closed Umami hook stub from index.html (see analytics/umami.ts).
import './analytics/installRedaction';
import { consumeSignupMarker } from './analytics/signupMarker';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { SessionProvider } from './shared/auth/session/SessionProvider';
import { CustomThemeProvider } from './shared/theme/ThemeProvider';
import { CssBaseline } from '@mui/material';

// Initialize i18n before rendering
import './i18n';

import 'shared/theme/fonts.css';
import './index.css';
import App from './App';
import ErrorBoundary from './shared/components/ErrorBoundary/ErrorBoundary';
import CrashFallback from './shared/components/ErrorBoundary/CrashFallback';

import { installOwnerStorageListener, reloadPage } from './state/local/owner';
import { leaveWithoutAsking } from './shared/utilities/guardUnload';

// Before the deferred tracker and the router read the URL.
consumeSignupMarker();

// Reload this tab if another tab switches accounts, even before this one has
// claimed local data (for example after an offline load, #802).
installOwnerStorageListener(() => {
    leaveWithoutAsking();
    reloadPage();
});

// A data router, so a page can hold back navigation (useBlocker, #613). One
// catch-all route keeps the routes themselves in AppRoutes.
const router = createBrowserRouter([
    {
        path: '*',
        element: (
            <CustomThemeProvider>
                <CssBaseline enableColorScheme />
                <ErrorBoundary fallback={<CrashFallback />}>
                    <App />
                </ErrorBoundary>
            </CustomThemeProvider>
        ),
    },
]);

const domElement = document.getElementById('root') as Element;
const root = createRoot(domElement);
root.render(
    <SessionProvider>
        <RouterProvider router={router} />
    </SessionProvider>
);
