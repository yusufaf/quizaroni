import { Whatshot } from '@mui/icons-material';
import { Chip, Tooltip } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { useEffectiveStreak } from 'shared/hooks/useEffectiveStreak';

type Props = {
    onClick?: () => void;
};

const StreakBadge = ({ onClick }: Props) => {
    const { t } = useTranslation('profile');
    const { days } = useEffectiveStreak();

    if (days <= 0) return null;

    return (
        <Tooltip title={t('achievements.streakTooltip', { count: days })}>
            <Chip
                icon={
                    <Whatshot
                        sx={{
                            color: (theme) =>
                                `${theme.palette.error.main} !important`,
                        }}
                    />
                }
                label={days}
                onClick={onClick}
                clickable={!!onClick}
                size="small"
                sx={{
                    fontWeight: 700,
                    backgroundColor: (theme) =>
                        alpha(theme.palette.error.main, 0.12),
                    border: (theme) =>
                        `0.0625rem solid ${alpha(theme.palette.error.main, 0.3)}`,
                }}
            />
        </Tooltip>
    );
};

export default StreakBadge;
