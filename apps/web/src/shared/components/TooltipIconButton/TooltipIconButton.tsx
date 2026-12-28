import { IconButton, Tooltip, type IconButtonProps } from '@mui/material';

type TooltipIconButtonProps = Omit<IconButtonProps, 'aria-label'> & {
    /** The button's accessible name, also shown as its tooltip. */
    label: string;
};

/**
 * An IconButton whose tooltip doubles as its accessible name.
 *
 * The `<span>` keeps hover working while the button is disabled (a disabled
 * button fires no mouse events), and `describeChild` stops the Tooltip from
 * putting its own `aria-label` on that `<span>`: the button is the only thing
 * that gets named, and the name is not announced twice (#118). The empty
 * `title` overrides the native one `describeChild` adds while closed.
 */
const TooltipIconButton = ({
    label,
    children,
    ...iconButtonProps
}: TooltipIconButtonProps) => (
    <Tooltip title={label} describeChild>
        <span title="">
            <IconButton {...iconButtonProps} aria-label={label}>
                {children}
            </IconButton>
        </span>
    </Tooltip>
);

export default TooltipIconButton;
