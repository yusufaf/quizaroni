import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    IconButton,
    InputAdornment,
    TextField,
    type TextFieldProps,
} from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';

type Props = Omit<TextFieldProps, 'type' | 'InputProps' | 'inputProps' | 'sx'>;

const PasswordField = ({ id, disabled, ...props }: Props) => {
    const { t } = useTranslation('auth');
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const [visible, setVisible] = useState(false);

    return (
        <TextField
            {...props}
            id={fieldId}
            disabled={disabled}
            type={visible ? 'text' : 'password'}
            // Edge draws its own reveal icon, which would sit next to ours.
            sx={{ '& input::-ms-reveal': { display: 'none' } }}
            // A shown password is a plain text input: keep browser spellcheck
            // from sending it anywhere and phones from changing it.
            inputProps={{
                spellCheck: false,
                autoCapitalize: 'none',
                autoCorrect: 'off',
            }}
            InputProps={{
                endAdornment: (
                    <InputAdornment position="end">
                        <IconButton
                            aria-label={t('fields.showPassword')}
                            aria-pressed={visible}
                            // TextField gives its label this id. It tells the
                            // buttons apart when a form has several.
                            aria-describedby={`${fieldId}-label`}
                            disabled={disabled}
                            edge="end"
                            // Keeps focus in the field on click.
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setVisible(!visible)}
                        >
                            {visible ? <VisibilityOff /> : <Visibility />}
                        </IconButton>
                    </InputAdornment>
                ),
            }}
        />
    );
};

export default PasswordField;
