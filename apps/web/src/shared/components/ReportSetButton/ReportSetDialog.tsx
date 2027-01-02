import { REPORT_REASONS } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import ReportDialog from 'shared/components/ReportDialog/ReportDialog';
import { useReportSet } from 'state/api/reportsAPI';

type Props = {
    open: boolean;
    studysetUUID: string;
    onClose: () => void;
    onReported: () => void;
};

const ReportSetDialog = ({ studysetUUID, ...dialog }: Props) => {
    const { t } = useTranslation();
    const { mutateAsync } = useReportSet();

    return (
        <ReportDialog
            {...dialog}
            title={t('report.title')}
            intro={t('report.intro')}
            reasons={REPORT_REASONS}
            messages={{
                already: t('report.already'),
                own: t('report.ownSet'),
                unavailable: t('report.unavailable'),
            }}
            send={(input) => mutateAsync({ studysetUUID, ...input })}
        />
    );
};

export default ReportSetDialog;
