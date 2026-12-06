import { lazy, ReactNode, Suspense } from 'react';
import { Box } from '@mui/material';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Landing from 'views/Landing/Landing';
import LoadingIndicator from 'shared/components/LoadingIndicator/LoadingIndicator';
import LoginForm from 'views/Login/LoginForm';
import SignupForm from 'views/Signup/SignupForm';
import ForgotPasswordForm from 'views/ForgotPassword/ForgotPasswordForm';
import ResetPasswordForm from 'views/ResetPassword/ResetPasswordForm';
import { useAuth } from 'shared/auth/useAuth';
import useCanonical from 'shared/hooks/useCanonical';

// Route-level code splitting: keep Landing eager (first paint for logged-out
// visitors); lazy-load everything else so heavy deps (jsPDF, data-grid,
// framer-motion, react-color, dicebear) stay out of the entry chunk.
const Home = lazy(() => import('views/Home/Home'));
const CreateSet = lazy(() => import('views/Create/CreateSet'));
const Profile = lazy(() => import('views/Profile/Profile'));
const ViewStudySet = lazy(() => import('views/ViewStudySet/ViewStudySet'));
const CombineSets = lazy(() => import('views/CombineSets/CombineSets'));
const Explore = lazy(() => import('views/Explore/Explore'));
const NotFound = lazy(() => import('views/NotFound/NotFound'));
const StudyMode = lazy(() => import('views/Study/StudyMode'));
const PublicStudySet = lazy(
    () => import('views/PublicStudySet/PublicStudySet')
);
const Admin = lazy(() => import('views/Admin/Admin'));
const Classes = lazy(() => import('views/Classes/Classes'));
const ClassPage = lazy(() => import('views/Classes/ClassPage'));
const AssignmentProgress = lazy(
    () => import('views/Classes/AssignmentProgress')
);
const JoinClass = lazy(() => import('views/Join/JoinClass'));

type RequireAuthProps = {
    children: ReactNode;
    authenticated: boolean;
};

const RequireAuth = ({ children, authenticated }: RequireAuthProps) => {
    const location = useLocation();
    const from = location.pathname + location.search;
    return authenticated ? (
        <>{children}</>
    ) : (
        <Navigate to="/login" state={{ from }} replace />
    );
};

// A full viewport tall while a lazy page loads, so the footer starts below
// the fold instead of jumping down when the page mounts (layout shift).
const RouteFallback = () => (
    <Box sx={{ minHeight: '100dvh' }}>
        <LoadingIndicator />
    </Box>
);

const AppRoutes = () => {
    const { isAuthenticated: authenticated } = useAuth();
    const { pathname } = useLocation();
    useCanonical(pathname);

    const protectedRoutes = [
        { path: '/create', element: <CreateSet /> },
        { path: '/create/:id', element: <CreateSet /> },
        { path: '/profile', element: <Profile /> },
        { path: '/combine/:id', element: <CombineSets /> },
        { path: '/edit/:id', element: <CreateSet /> },
        { path: '/study/:studysetId/:mode', element: <StudyMode /> },
        { path: '/admin', element: <Admin /> },
        { path: '/classes', element: <Classes /> },
        { path: '/classes/:classId', element: <ClassPage /> },
        {
            path: '/classes/:classId/assignments/:assignmentId',
            element: <AssignmentProgress />,
        },
    ];

    return (
        <Suspense fallback={<RouteFallback />}>
            <Routes>
                {/* Public Routes */}
                <Route
                    path="/"
                    element={authenticated ? <Home /> : <Landing />}
                />
                <Route path="/login" element={<LoginForm />} />
                <Route path="/signUp" element={<SignupForm />} />
                <Route
                    path="/forgot-password"
                    element={<ForgotPasswordForm />}
                />
                <Route path="/reset-password" element={<ResetPasswordForm />} />

                {/* Study set view — full owner experience when authenticated,
                    read-only public page (via the no-auth endpoint) otherwise.
                    ViewStudySet itself falls back to that public page when the
                    set isn't in the signed-in user's library. Keeping the same
                    URL means existing share links keep working for logged-out
                    visitors and crawlers. */}
                <Route
                    path="/view/:id"
                    element={
                        authenticated ? <ViewStudySet /> : <PublicStudySet />
                    }
                />

                {/* Logged-out visitors get Featured, Community and a sign-up
                    banner (#139); Explore branches on auth itself. */}
                <Route path="/explore" element={<Explore />} />

                {/* Class join and invite links: show the class before
                    sign-up. */}
                <Route path="/join/:code" element={<JoinClass />} />
                <Route path="/join/invite/:token" element={<JoinClass />} />

                {/* Protected Routes */}
                {protectedRoutes.map(({ path, element }) => (
                    <Route
                        key={path}
                        path={path}
                        element={
                            <RequireAuth authenticated={authenticated}>
                                {element}
                            </RequireAuth>
                        }
                    />
                ))}

                <Route path="*" element={<NotFound />} />
            </Routes>
        </Suspense>
    );
};

export default AppRoutes;
