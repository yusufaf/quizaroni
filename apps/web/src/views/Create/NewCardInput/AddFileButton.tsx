import {
    IconButton,
    ListItemIcon,
    ListItemText,
    Menu,
    MenuItem,
    Tooltip,
    Typography,
} from '@mui/material';
import { type ReactNode, type RefObject, useId, useState } from 'react';

type Props = {
    buttonRef: RefObject<HTMLButtonElement>;
    icon: ReactNode;
    label: string;
    /** Names the menu, when there is a choice. */
    menuTooltip: string;
    /** Why nothing can be added yet; undefined when it can. */
    blockedHint: string | undefined;
    choices: { icon: ReactNode; text: string; onChoose: () => void }[];
};

/** Does its only choice directly, or offers several in a menu. */
const AddFileButton = ({
    buttonRef,
    icon,
    label,
    menuTooltip,
    blockedHint,
    choices,
}: Props) => {
    const menuId = useId();
    const hintId = useId();
    const [open, setOpen] = useState(false);
    const only = choices.length === 1 ? choices[0] : undefined;

    return (
        <>
            <Tooltip title={only ? only.text : menuTooltip} placement="top">
                <IconButton
                    ref={buttonRef}
                    onClick={only ? only.onChoose : () => setOpen(true)}
                    size="small"
                    aria-label={label}
                    aria-haspopup={only ? undefined : 'menu'}
                    aria-expanded={only ? undefined : open}
                    aria-controls={open ? menuId : undefined}
                >
                    {icon}
                </IconButton>
            </Tooltip>
            <Menu
                id={menuId}
                anchorEl={() => buttonRef.current!}
                open={open}
                onClose={() => setOpen(false)}
                MenuListProps={{
                    'aria-describedby': blockedHint ? hintId : undefined,
                }}
            >
                {choices.map((choice) => (
                    <MenuItem
                        key={choice.text}
                        disabled={!!blockedHint}
                        onClick={() => {
                            setOpen(false);
                            choice.onChoose();
                        }}
                    >
                        <ListItemIcon>{choice.icon}</ListItemIcon>
                        <ListItemText>{choice.text}</ListItemText>
                    </MenuItem>
                ))}
                {blockedHint && (
                    <Typography
                        component="li"
                        role="none"
                        id={hintId}
                        variant="body2"
                        sx={{ px: 2, py: 1, maxWidth: '16rem' }}
                    >
                        {blockedHint}
                    </Typography>
                )}
            </Menu>
        </>
    );
};

export default AddFileButton;
