import { lazy, ReactNode, Suspense } from 'react';
import { Box } from '@mui/material';
import {
    Routes,
    Route,
    Navigate,
    useLocation,
    useParams,
} from 'react-router-dom';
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
const Import = lazy(() => import('views/Import/Import'));
const Textbooks = lazy(() => import('views/Textbooks/Textbooks'));
const TextbookPage = lazy(() => import('views/Textbooks/TextbookPage'));
const AddChapters = lazy(() => import('views/Textbooks/AddChapters'));
const ChapterPage = lazy(() => import('views/Textbooks/ChapterPage'));
const Explore = lazy(() => import('views/Explore/Explore'));
const NotFound = lazy(() => import('views/NotFound/NotFound'));
const StudyMode = lazy(() => import('views/Study/StudyMode'));
const GuestStudyMode = lazy(() => import('views/Study/GuestStudyMode'));
const PublicStudySet = lazy(
    () => import('views/PublicStudySet/PublicStudySet')
);
const PublicProfile = lazy(() => import('views/PublicProfile/PublicProfile'));
const Admin = lazy(() => import('views/Admin/Admin'));
const Classes = lazy(() => import('views/Classes/Classes'));
const ClassPage = lazy(() => import('views/Classes/ClassPage'));
const AssignmentProgress = lazy(
    () => import('views/Classes/AssignmentProgress')
);
const JoinClass = lazy(() => import('views/Join/JoinClass'));
const ChangePasswordForm = lazy(
    () => import('views/ChangePassword/ChangePasswordForm')
);

// A new editor for each set: going from /edit/:id to /create would
// otherwise keep the old set's form, and its unsaved changes, on screen.
const SetEditor = () => {
    const { id } = useParams();
    return <CreateSet key={id ?? 'new'} />;
};

const CHANGE_PASSWORD_PATH = '/change-password';
// Signing in on one of these keeps the destination that led there, so the
// return path after the change is never the login page itself.
const AUTH_PAGES = new Set([
    '/login',
    '/signUp',
    '/forgot-password',
    '/reset-password',
]);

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

// The page's address before 0.14.0. The server's Drive backup links still use it.
const OldSettingsAddress = () => {
    const { search, hash } = useLocation();
    return <Navigate to={{ pathname: '/settings', search, hash }} replace />;
};

// A full viewport tall while a lazy page loads, so the footer starts below
// the fold instead of jumping down when the page mounts (layout shift).
const RouteFallback = () => (
    <Box sx={{ minHeight: '100dvh' }}>
        <LoadingIndicator />
    </Box>
);

const AppRoutes = () => {
    const { isAuthenticated: authenticated, mustChangePassword } = useAuth();
    const location = useLocation();
    const { pathname } = location;
    useCanonical(pathname);

    // A teacher-created account changes its temporary password first (#275).
    if (
        authenticated &&
        mustChangePassword &&
        pathname !== CHANGE_PASSWORD_PATH
    ) {
        const from: unknown = AUTH_PAGES.has(pathname)
            ? location.state?.from
            : pathname + location.search;
        return (
            <Navigate
                to={CHANGE_PASSWORD_PATH}
                state={from ? { from } : undefined}
                replace
            />
        );
    }

    const protectedRoutes = [
        { path: '/create', element: <SetEditor /> },
        { path: '/create/:id', element: <SetEditor /> },
        { path: '/settings', element: <Profile /> },
        { path: '/combine/:id', element: <CombineSets /> },
        { path: '/edit/:id', element: <SetEditor /> },
        { path: '/import', element: <Import /> },
        { path: '/textbooks/:slug/add', element: <AddChapters /> },
        { path: '/admin', element: <Admin /> },
        { path: CHANGE_PASSWORD_PATH, element: <ChangePasswordForm /> },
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

                {/* Logged out, public sets can be studied without saving
                    progress; anything else goes to login. */}
                <Route
                    path="/study/:studysetId/:mode"
                    element={authenticated ? <StudyMode /> : <GuestStudyMode />}
                />

                {/* Logged-out visitors get Featured, Community and a sign-up
                    banner (#139); Explore branches on auth itself. */}
                <Route path="/explore" element={<Explore />} />

                {/* Anyone can read a book's chapters; studying one needs an
                    account. */}
                <Route path="/textbooks" element={<Textbooks />} />
                <Route path="/textbooks/:slug" element={<TextbookPage />} />
                <Route
                    path="/textbooks/:slug/:chapter"
                    element={<ChapterPage />}
                />

                <Route path="/u/:username" element={<PublicProfile />} />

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

                <Route path="/profile" element={<OldSettingsAddress />} />
                <Route path="*" element={<NotFound />} />
            </Routes>
        </Suspense>
    );
};

export default AppRoutes;
