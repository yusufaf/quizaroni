import { styled } from '@mui/material/styles';
import { type ComponentPropsWithoutRef, forwardRef } from 'react';

// The invisible copy of the text and the textarea share one grid cell, so the
// textarea is as tall as its text, up to four lines.
const Sizer = styled('div')({
    display: 'grid',
    width: '100%',
    '&::after, & > textarea': { gridArea: '1 / 1', minWidth: 0 },
    '&::after': {
        // The space gives a trailing line break its line.
        content: 'attr(data-value) " "',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'break-word',
        visibility: 'hidden',
        overflow: 'hidden',
        maxHeight: 'calc(4 * 1.4375em)',
        boxSizing: 'border-box',
    },
});

/**
 * A textarea that grows with its text through CSS. MUI's own measures itself
 * with a forced layout of the whole page, per field, which freezes the editor
 * on a large set (#618).
 */
const GrowingTextarea = forwardRef<
    HTMLTextAreaElement,
    ComponentPropsWithoutRef<'textarea'>
>(function GrowingTextarea(props, ref) {
    return (
        <Sizer data-value={props.value || props.placeholder}>
            <textarea
                {...props}
                ref={ref}
                rows={1}
                style={{
                    ...props.style,
                    height: '100%',
                    boxSizing: 'border-box',
                }}
            />
        </Sizer>
    );
});

export default GrowingTextarea;
