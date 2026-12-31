import { useLayoutEffect, useRef, useState } from 'react';
import { Box, MenuItem, MenuList, Typography } from '@mui/material';
import { Check } from '@mui/icons-material';
import type { NamedColor } from 'shared/types';

type Props = {
    colors: NamedColor[];
    /** The card's color, or '' if it has none. */
    currentColor: string;
    label: string;
    onPick: (color: NamedColor) => void;
};

const NamedColorList = ({ colors, currentColor, label, onPick }: Props) => {
    const listRef = useRef<HTMLUListElement>(null);
    // Two names can have the same color. Only the one picked is marked.
    const [pickedName, setPickedName] = useState<string>();

    const isCurrent = ({ color }: NamedColor) =>
        color.toLowerCase() === currentColor.toLowerCase();
    const pickedIndex = colors.findIndex(
        (item) => item.name === pickedName && isCurrent(item)
    );
    const currentIndex =
        pickedIndex >= 0 ? pickedIndex : colors.findIndex(isCurrent);

    // Only on opening: later it would move the rows under the pointer.
    useLayoutEffect(() => {
        const list = listRef.current;
        const row = list?.querySelector<HTMLElement>('[aria-selected="true"]');
        if (!list || !row) return;
        list.scrollTop =
            row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    }, []);

    return (
        <MenuList
            ref={listRef}
            role="listbox"
            aria-label={label}
            disablePadding
            sx={{
                // Ends partway through a row, to show that it scrolls. Leaves
                // room for the picker below it on short screens.
                maxHeight: {
                    xs: 'clamp(5.5rem, calc(100vh - 26rem), 10.5rem)',
                    sm: 'clamp(5.5rem, calc(100vh - 26rem), 9.5rem)',
                },
                overflowY: 'auto',
            }}
        >
            {colors.map((item, i) => (
                <MenuItem
                    key={`${item.name}-${i}`}
                    role="option"
                    selected={i === currentIndex}
                    aria-selected={i === currentIndex}
                    title={item.name}
                    onClick={() => {
                        setPickedName(item.name);
                        onPick(item);
                    }}
                    sx={{ gap: '0.75rem', px: '0.75rem' }}
                >
                    <Box
                        sx={{
                            width: '1.25rem',
                            height: '1.25rem',
                            flexShrink: 0,
                            borderRadius: '0.25rem',
                            border: '1px solid',
                            borderColor: 'text.secondary',
                        }}
                        style={{ backgroundColor: item.color }}
                    />
                    <Typography
                        component="span"
                        variant="body2"
                        sx={{
                            flex: 1,
                            display: '-webkit-box',
                            WebkitBoxOrient: 'vertical',
                            WebkitLineClamp: 2,
                            overflow: 'hidden',
                            overflowWrap: 'anywhere',
                            whiteSpace: 'normal',
                        }}
                    >
                        {item.name}
                    </Typography>
                    {i === currentIndex && <Check fontSize="small" />}
                </MenuItem>
            ))}
        </MenuList>
    );
};

export default NamedColorList;
