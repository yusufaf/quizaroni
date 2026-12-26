import { type FormEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, Button, FormLabel, TextField } from '@mui/material';
import { dateLocale } from '../../i18n/languages';
import { submitAgeCheck } from 'shared/auth/session/sessionClient';
import { authErrorMessage } from 'views/Login/authErrorMessage';

const YEARS_BACK = 120;
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

type Props = {
    onAnswered: (passed: boolean) => Promise<void>;
    onError: (message: string | null) => void;
};

// The first step of sign-up on servers with a minimum age. It must not say
// that there is one, and the answer goes to the server and nowhere else.
const BirthDateQuestion = ({ onAnswered, onError }: Props) => {
    const { t, i18n } = useTranslation('auth');
    const [month, setMonth] = useState('');
    const [year, setYear] = useState('');
    const [checked, setChecked] = useState(false);
    const [pending, setPending] = useState(false);
    const monthRef = useRef<HTMLSelectElement>(null);
    const yearRef = useRef<HTMLSelectElement>(null);

    const monthName = new Intl.DateTimeFormat(dateLocale(i18n.language), {
        month: 'long',
        timeZone: 'UTC',
    });
    const thisYear = new Date().getFullYear();
    const years = Array.from({ length: YEARS_BACK + 1 }, (_, i) => thisYear - i);

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault();
        setChecked(true);
        if (!month || !year) {
            (month ? yearRef : monthRef).current?.focus();
            return;
        }
        setPending(true);
        onError(null);
        try {
            await onAnswered(
                await submitAgeCheck({
                    year: Number(year),
                    month: Number(month),
                })
            );
        } catch (err) {
            onError(authErrorMessage(err, t));
        } finally {
            setPending(false);
        }
    };

    const field = (value: string) => ({
        select: true,
        required: true,
        fullWidth: true,
        value,
        error: checked && !value,
        helperText: checked && !value ? t('errors.birthDate') : undefined,
        SelectProps: { native: true },
        // Otherwise the label overlaps the placeholder option.
        InputLabelProps: { shrink: true },
    });

    return (
        <Box
            component="form"
            noValidate
            onSubmit={onSubmit}
            sx={{ mt: 2, minWidth: { sm: 360 } }}
        >
            <Box
                component="fieldset"
                sx={{ border: 0, m: 0, p: 0, minWidth: 0, textAlign: 'left' }}
            >
                <FormLabel component="legend" sx={{ mb: 2, p: 0 }}>
                    {t('signup.birthQuestion')}
                </FormLabel>
                <Box sx={{ display: 'flex', gap: 2 }}>
                    <TextField
                        {...field(month)}
                        id="signup-birth-month"
                        label={t('fields.birthMonth')}
                        autoFocus
                        inputRef={monthRef}
                        inputProps={{ autoComplete: 'bday-month' }}
                        onChange={(e) => setMonth(e.target.value)}
                    >
                        <option value="">{t('fields.selectMonth')}</option>
                        {MONTHS.map((m) => (
                            <option key={m} value={m}>
                                {monthName.format(Date.UTC(2000, m - 1))}
                            </option>
                        ))}
                    </TextField>
                    <TextField
                        {...field(year)}
                        id="signup-birth-year"
                        label={t('fields.birthYear')}
                        inputRef={yearRef}
                        inputProps={{ autoComplete: 'bday-year' }}
                        onChange={(e) => setYear(e.target.value)}
                    >
                        <option value="">{t('fields.selectYear')}</option>
                        {years.map((y) => (
                            <option key={y} value={y}>
                                {y}
                            </option>
                        ))}
                    </TextField>
                </Box>
            </Box>
            <Button
                type="submit"
                variant="contained"
                fullWidth
                disabled={pending}
                sx={{ mt: 2 }}
            >
                {t('signup.continue')}
            </Button>
        </Box>
    );
};

export default BirthDateQuestion;
