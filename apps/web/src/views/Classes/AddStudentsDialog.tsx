import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import {
    type BulkStudentInput,
    type BulkStudentRowError,
    type CreatedStudent,
    validateBulkStudentRows,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { decodeCsvBytes, parseCsv } from 'shared/utilities/csv';
import { isHttpStatus } from 'state/api/apiClient';
import { useCreateStudents } from 'state/api/classesAPI';
import CredentialSlips from './CredentialSlips';
import { rosterFromCsv, type RosterResult } from './studentRoster';

type FileError = Extract<RosterResult, { ok: false }>['reason'];

type Step =
    | { kind: 'choose'; fileError: FileError | null }
    | { kind: 'preview'; rows: BulkStudentInput[] }
    | { kind: 'done'; students: CreatedStudent[] };

const FILE_ERROR_KEY = {
    empty: 'classes.people.addStudents.errors.empty',
    too_many: 'classes.people.addStudents.errors.tooMany',
    no_name: 'classes.people.addStudents.errors.noName',
} as const;

const ERROR_KEY = {
    'name:invalid': 'classes.people.addStudents.errors.invalidName',
    'username:invalid': 'classes.people.addStudents.errors.invalidUsername',
    'username:duplicate': 'classes.people.addStudents.errors.duplicate',
    'username:taken': 'classes.people.addStudents.errors.taken',
} as const;

const errorKey = (e: BulkStudentRowError) =>
    ERROR_KEY[`${e.field}:${e.reason}` as keyof typeof ERROR_KEY] ??
    ERROR_KEY['name:invalid'];

type Props = {
    classId: string;
    className: string;
    open: boolean;
    onClose: () => void;
};

// Choose a CSV, check the rows, create the accounts, then show the
// temporary passwords once (#275). People.tsx remounts it on every open.
const AddStudentsDialog = ({ classId, className, open, onClose }: Props) => {
    const { t } = useTranslation();
    const create = useCreateStudents(classId);
    const [step, setStep] = useState<Step>({ kind: 'choose', fileError: null });
    const [serverErrors, setServerErrors] = useState<BulkStudentRowError[]>([]);
    // Bumped by each Print click, so the slips can be printed again (say on
    // Letter, then on A4).
    const [printSeq, setPrintSeq] = useState(0);
    useEffect(() => {
        if (printSeq > 0) window.print();
    }, [printSeq]);

    const rows = step.kind === 'preview' ? step.rows : null;
    const clientErrors = useMemo(
        () => (rows ? validateBulkStudentRows(rows) : []),
        [rows]
    );
    const errorsByRow = useMemo(() => {
        const byRow = new Map<number, BulkStudentRowError[]>();
        for (const e of [...clientErrors, ...serverErrors]) {
            byRow.set(e.row, [...(byRow.get(e.row) ?? []), e]);
        }
        return byRow;
    }, [clientErrors, serverErrors]);

    // The passwords exist only in this dialog, so leaving asks first.
    const done = step.kind === 'done';
    useEffect(() => {
        if (!done) return;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [done]);

    const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        const roster = rosterFromCsv(
            parseCsv(decodeCsvBytes(await file.arrayBuffer()))
        );
        setServerErrors([]);
        setStep(
            roster.ok
                ? { kind: 'preview', rows: roster.students }
                : { kind: 'choose', fileError: roster.reason }
        );
    };

    const submit = async () => {
        if (!rows || clientErrors.length > 0) return;
        try {
            const result = await create.mutateAsync(rows);
            if (result.kind === 'invalid') setServerErrors(result.errors);
            else setStep({ kind: 'done', students: result.students });
        } catch (error) {
            toast.error(
                isHttpStatus(error, 429)
                    ? t('classes.people.addStudents.errors.rateLimited')
                    : t('classes.people.addStudents.errors.failed')
            );
        }
    };

    // Only the Done button closes the last step.
    const handleClose = (_event: unknown, reason?: string) => {
        if (done && reason !== undefined) return;
        if (create.isPending) return;
        onClose();
    };

    const rowErrorCount = errorsByRow.size;

    return (
        <Dialog
            open={open}
            onClose={handleClose}
            fullWidth
            maxWidth={step.kind === 'choose' ? 'xs' : 'md'}
        >
            <DialogTitle>{t('classes.people.addStudents.title')}</DialogTitle>
            <DialogContent>
                {step.kind === 'choose' && (
                    <>
                        <DialogContentText sx={{ mb: 2 }}>
                            {t('classes.people.addStudents.formatHint')}
                        </DialogContentText>
                        {step.fileError && (
                            <Alert severity="error" role="alert" sx={{ mb: 2 }}>
                                {t(FILE_ERROR_KEY[step.fileError])}
                            </Alert>
                        )}
                        <Button variant="contained" component="label">
                            {t('classes.people.addStudents.chooseFile')}
                            <input
                                type="file"
                                hidden
                                accept=".csv,.tsv,.txt,text/csv"
                                onChange={(e) => void chooseFile(e)}
                            />
                        </Button>
                    </>
                )}
                {step.kind === 'preview' && (
                    <>
                        {rowErrorCount > 0 && (
                            <Alert severity="error" role="alert" sx={{ mb: 2 }}>
                                {t('classes.people.addStudents.rowErrors', {
                                    count: rowErrorCount,
                                })}
                            </Alert>
                        )}
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell>
                                        {t(
                                            'classes.people.addStudents.columns.row'
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        {t(
                                            'classes.people.addStudents.columns.name'
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        {t(
                                            'classes.people.addStudents.columns.username'
                                        )}
                                    </TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {step.rows.map((row, i) => {
                                    const errors = errorsByRow.get(i) ?? [];
                                    return (
                                        <TableRow key={i}>
                                            <TableCell>{i + 1}</TableCell>
                                            <TableCell>
                                                {row.name}
                                                {errors.length > 0 && (
                                                    <Typography
                                                        variant="body2"
                                                        color="error"
                                                    >
                                                        {errors
                                                            .map((e) =>
                                                                t(errorKey(e))
                                                            )
                                                            .join(' ')}
                                                    </Typography>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                {row.username ?? (
                                                    <Chip
                                                        size="small"
                                                        label={t(
                                                            'classes.people.addStudents.autoUsername'
                                                        )}
                                                    />
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </>
                )}
                {step.kind === 'done' && (
                    <>
                        <Typography sx={{ mb: 2 }}>
                            {t('classes.people.addStudents.created', {
                                count: step.students.length,
                            })}
                        </Typography>
                        <Alert severity="warning" sx={{ mb: 2 }}>
                            {t('classes.people.addStudents.onlyOnce')}
                        </Alert>
                        <Button
                            variant="contained"
                            size="large"
                            onClick={() => setPrintSeq((n) => n + 1)}
                        >
                            {t('classes.people.addStudents.printSlips')}
                        </Button>
                        {printSeq > 0 && (
                            <CredentialSlips
                                className={className}
                                students={step.students}
                                signInUrl={`${window.location.origin}/login`}
                            />
                        )}
                    </>
                )}
            </DialogContent>
            <DialogActions>
                {step.kind === 'choose' && (
                    <Button onClick={onClose}>{t('buttons.cancel')}</Button>
                )}
                {step.kind === 'preview' && (
                    <>
                        <Button
                            onClick={() => {
                                setServerErrors([]);
                                setStep({ kind: 'choose', fileError: null });
                            }}
                            disabled={create.isPending}
                        >
                            {t('classes.people.addStudents.chooseAnother')}
                        </Button>
                        <Button
                            variant="contained"
                            onClick={() => void submit()}
                            disabled={
                                create.isPending || clientErrors.length > 0
                            }
                        >
                            {t('classes.people.addStudents.submit', {
                                count: step.rows.length,
                            })}
                        </Button>
                    </>
                )}
                {step.kind === 'done' && (
                    <Button onClick={onClose}>{t('buttons.done')}</Button>
                )}
            </DialogActions>
        </Dialog>
    );
};

export default AddStudentsDialog;
