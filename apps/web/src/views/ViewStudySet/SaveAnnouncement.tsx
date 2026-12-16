import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';

// Tells screen readers the set was saved after the editor opens this page
// (#555). Only then is there a region at all. It renders empty first and the
// text arrives in an effect: a status region that already has text when it
// mounts isn't announced.
const SaveAnnouncement = () => {
    const { t } = useTranslation();
    const location = useLocation();
    const navigate = useNavigate();
    const [announcement, setAnnouncement] = useState('');
    const state = location.state as { saved?: boolean } | null;
    const [afterSave] = useState(() => state?.saved === true);

    useEffect(() => {
        if (!state?.saved) return;
        setAnnouncement(t('viewStudySet.saved'));
        // Drop the flag, so a reload or Back doesn't announce it again.
        const { saved: _saved, ...rest } = state;
        void navigate(location.pathname + location.search, {
            replace: true,
            state: Object.keys(rest).length > 0 ? rest : null,
        });
    }, [state, location.pathname, location.search, navigate, t]);

    if (!afterSave) return null;
    return (
        <VisuallyHidden role="status" aria-live="polite">
            {announcement}
        </VisuallyHidden>
    );
};

export default SaveAnnouncement;
