import styled from '@emotion/styled';
import { Typography, ToggleButtonGroup, ToggleButton } from '@mui/material';
import HelpTooltip from 'components/HelpTooltip/HelpTooltip';

/** A setting's name with its help icon beside it. */
export const SettingLabelRow = styled('div')({
    display: 'flex',
    alignItems: 'center',
    gap: '0.25rem',
    '& > :first-of-type': { minWidth: 0 },
});

type Props = {
    label: string;
    /** Explains the setting, behind a help icon next to its name. */
    help?: string;
    selectedValue: any;
    options: { value: any; ariaLabel: string; label: string }[];
    onChange: (
        event: React.MouseEvent<HTMLElement, MouseEvent>,
        value: any,
        property?: string
    ) => void;
    property?: string;
};

const SettingsToggle = ({
    label,
    help,
    selectedValue,
    options,
    onChange,
    property,
}: Props) => {
    return (
        <div>
            <SettingLabelRow>
                <Typography variant="subtitle1">{label}</Typography>
                {help && <HelpTooltip label={label} text={help} />}
            </SettingLabelRow>
            <ToggleButtonGroup
                value={selectedValue}
                exclusive
                aria-label={label}
                onChange={(event, value) => {
                    // MUI sends null for a click on the selected option.
                    if (value !== null) onChange(event, value, property);
                }}
            >
                {options.map((option) => (
                    <ToggleButton
                        key={option.value}
                        value={option.value}
                        aria-label={option.ariaLabel}
                    >
                        {option.label}
                    </ToggleButton>
                ))}
            </ToggleButtonGroup>
        </div>
    );
};

export default SettingsToggle;
