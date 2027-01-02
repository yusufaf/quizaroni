import { PROFILE_REPORT_REASONS } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import ReportDialog from 'shared/components/ReportDialog/ReportDialog';
import { useReportProfile } from 'state/api/reportsAPI';

type Props = {
    open: boolean;
    username: string;
    onClose: () => void;
    onReported: () => void;
    onExited: () => void;
};

const ReportProfileDialog = ({ username, ...dialog }: Props) => {
    const { t } = useTranslation('publicProfile');
    const { mutateAsync } = useReportProfile();

    return (
        <ReportDialog
            {...dialog}
            title={t('report.title')}
            intro={t('report.intro', { username })}
            reasons={PROFILE_REPORT_REASONS}
            messages={{
                already: t('report.already'),
                own: t('report.own'),
                unavailable: t('report.unavailable'),
            }}
            send={(input) => mutateAsync({ username, ...input })}
        />
    );
};

export default ReportProfileDialog;
