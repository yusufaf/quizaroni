import { TextField, Typography } from '@mui/material/';
import { useState } from 'react';

type Props = {
    isEditing: boolean;
    style?: object;
    value: string;
    placeholder?: string;
    onBlur: (editedValue: string, openedValue: string) => void;
};

// Mounted for each edit, so it starts from the current value.
const EditField = ({
    style,
    value,
    placeholder,
    onBlur,
}: Omit<Props, 'isEditing'>) => {
    // `value` can change while the field is open.
    const [openedValue] = useState(value);
    const [editedValue, setEditedValue] = useState(value);

    const handleChange = (event) => {
        setEditedValue(event.target.value);
    };

    const handleOnBlur = () => {
        onBlur(editedValue, openedValue);
    };

    return (
        <TextField
            autoFocus
            variant="standard"
            fullWidth
            multiline
            value={editedValue}
            // error={editedValue === ""}
            placeholder={placeholder}
            onBlur={handleOnBlur}
            onChange={handleChange}
            sx={style}
        />
    );
};

const EditableTextField = ({
    isEditing,
    style = {},
    value,
    placeholder = 'No value',
    onBlur,
}: Props) => {
    return (
        <>
            {!isEditing ? (
                <Typography
                    sx={{
                        wordBreak: 'break-word',
                        width: '100%',
                        opacity: value ? 1 : 0.5, // Adjust opacity
                    }}
                >
                    {value || placeholder}
                </Typography>
            ) : (
                <EditField
                    style={style}
                    value={value}
                    placeholder={placeholder}
                    onBlur={onBlur}
                />
            )}
        </>
    );
};

export default EditableTextField;
