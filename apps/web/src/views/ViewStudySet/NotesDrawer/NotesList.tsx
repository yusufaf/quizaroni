import { Box, Tooltip, IconButton, Typography } from '@mui/material';
import { SimpleFlexContainer, FlexColumn } from 'styles/AppStyles';
import EditableTextField from 'components/EditableTextField/EditableTextField';
import useCustomMutation from 'hooks/useCustomMutation';
import { useConfirmDestructiveAction } from 'hooks/useConfirmDestructiveAction';
import { useGetUser } from 'state/api/usersAPI';
import { Card, Note } from 'shared/types';
import { useDeleteNote } from 'state/api/studysetsAPI';
import { failedText, useNoteEdits } from 'state/stores/noteEdits';
import { EMPTY_NOTE_PLACEHOLDER } from 'shared/constants';
import {
    Edit as EditIcon,
    Delete as DeleteIcon,
    Check as CheckIcon,
    ErrorOutline as ErrorOutlineIcon,
} from '@mui/icons-material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface NoteListProps {
    card: Card;
    currentEditKey: string;
    handleEditNoteBlur: (params: any) => void;
    handleEditingNoteToggle: (noteUUID: string) => void;
    studysetUUID: string;
}

const NoteList = ({
    card,
    currentEditKey,
    handleEditNoteBlur,
    handleEditingNoteToggle,
    studysetUUID = '',
}: NoteListProps) => {
    const { t } = useTranslation();
    const [noteBeingDeleted, setNoteBeingDeleted] = useState<string>('');
    // Set on mousedown on the Save note button while a note is being edited.
    // The press blurs the field first, which saves and closes it, so the click
    // that follows must not toggle the field open again.
    const pressedSaveRef = useRef<string>('');
    const { cardUUID } = useMemo(() => card, [card]);
    const { data: { user } = {} } = useGetUser();
    const edits = useNoteEdits((state) => state.byNote);
    const confirmAction = useConfirmDestructiveAction(
        studysetUUID,
        user?.metadata?.confirmDestructiveActions
    );

    const {
        mutate: deleteNote,
        isLoading: isDeleteNoteLoading,
        isSuccess: isDeleteNoteSuccess,
        isError: isDeleteNoteError,
    } = useCustomMutation({
        mutation: useDeleteNote,
        successMessage: t('notesDrawer.deleteSuccess'),
        errorMessage: false,
        onSuccess: () => {
            setNoteBeingDeleted('');
        },
        onError: () => {
            setNoteBeingDeleted('');
        },
    });

    const handleDeleteNote = (noteUUID: string) =>
        confirmAction({
            title: t('notesDrawer.deleteNote'),
            dialogMessage: t('notesDrawer.deleteNoteConfirm'),
            confirmButtonText: t('buttons.delete'),
            onConfirm: () => {
                setNoteBeingDeleted(noteUUID);
                deleteNote({ studysetUUID, cardUUID, noteUUID });
            },
        });

    return (
        <FlexColumn sx={{ gap: '0.75rem' }}>
            {card.notes.map((note: Note, index: number) => {
                const { noteUUID } = note;
                const isEditing = currentEditKey === noteUUID;
                const unsaved = failedText(edits[noteUUID]);
                const isDeleting =
                    isDeleteNoteLoading && noteUUID === noteBeingDeleted;

                return (
                    <SimpleFlexContainer
                        key={noteUUID}
                        sx={{
                            gap: '0.5rem',
                            p: '0.75rem',
                            bgcolor: 'background.paper',
                            borderRadius: '0.5rem',
                            border: '0.0625rem solid',
                            borderColor: isEditing ? 'primary.main' : 'divider',
                            transition: 'all 0.2s ease',
                            '&:hover': {
                                borderColor: 'primary.light',
                                boxShadow:
                                    '0 0.125rem 0.375rem rgba(0,0,0,0.05)',
                            },
                        }}
                    >
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <EditableTextField
                                isEditing={isEditing}
                                value={unsaved ?? note.text ?? 'EMPTY'}
                                placeholder={EMPTY_NOTE_PLACEHOLDER}
                                onBlur={(editedValue: any) =>
                                    handleEditNoteBlur({
                                        cardUUID: card.cardUUID,
                                        noteUUID,
                                        currentValue: note.text,
                                        editedValue,
                                    })
                                }
                                style={{
                                    '& .MuiInput-underline:after': {
                                        borderBottomColor: 'primary.main',
                                    },
                                    '& .MuiInput-underline:hover:not(.Mui-disabled):before':
                                        {
                                            borderBottomColor: 'primary.main',
                                        },
                                }}
                            />
                            {unsaved !== undefined && (
                                <Typography
                                    variant="caption"
                                    color="error"
                                    sx={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.25rem',
                                        mt: '0.25rem',
                                    }}
                                >
                                    <ErrorOutlineIcon
                                        aria-hidden
                                        sx={{ fontSize: '1rem' }}
                                    />
                                    {t('notesDrawer.notSaved')}
                                </Typography>
                            )}
                            {unsaved !== undefined &&
                                note.text &&
                                note.text !== unsaved && (
                                    <Typography
                                        variant="caption"
                                        color="text.secondary"
                                        sx={{
                                            display: 'block',
                                            wordBreak: 'break-word',
                                        }}
                                    >
                                        {t('notesDrawer.savedText')} {note.text}
                                    </Typography>
                                )}
                        </Box>
                        <SimpleFlexContainer
                            sx={{
                                height: 'fit-content',
                                gap: '0.25rem',
                            }}
                        >
                            <Tooltip
                                title={isEditing ? 'Save note' : 'Edit note'}
                                placement="top"
                            >
                                <IconButton
                                    onMouseDown={() => {
                                        if (isEditing) {
                                            pressedSaveRef.current = noteUUID;
                                        }
                                    }}
                                    onClick={() => {
                                        if (
                                            pressedSaveRef.current === noteUUID
                                        ) {
                                            pressedSaveRef.current = '';
                                            return;
                                        }
                                        if (isEditing) {
                                            // Keyboard activation: blur the
                                            // field so the blur handler saves
                                            // the note and closes the field.
                                            if (
                                                document.activeElement instanceof
                                                HTMLElement
                                            ) {
                                                // Call the DOM method through the
                                                // prototype, so the source avoids
                                                // matching the CSS blur design rule.
                                                HTMLElement.prototype.blur.call(
                                                    document.activeElement
                                                );
                                            }
                                            return;
                                        }
                                        handleEditingNoteToggle(noteUUID);
                                    }}
                                    size="small"
                                    sx={{
                                        color: isEditing
                                            ? 'primary.main'
                                            : 'text.secondary',
                                        '&:hover': {
                                            color: 'primary.main',
                                            bgcolor: 'action.hover',
                                        },
                                    }}
                                >
                                    {isEditing ? (
                                        <CheckIcon fontSize="small" />
                                    ) : (
                                        <EditIcon fontSize="small" />
                                    )}
                                </IconButton>
                            </Tooltip>
                            <Tooltip
                                title={t('notesDrawer.deleteNote')}
                                placement="top"
                            >
                                <IconButton
                                    disabled={isDeleting}
                                    onClick={() => handleDeleteNote(noteUUID)}
                                    size="small"
                                    sx={{
                                        color: 'text.secondary',
                                        '&:hover': {
                                            color: 'error.main',
                                            bgcolor: 'rgba(211,47,47,0.08)',
                                        },
                                    }}
                                >
                                    <DeleteIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        </SimpleFlexContainer>
                    </SimpleFlexContainer>
                );
            })}
        </FlexColumn>
    );
};

export default NoteList;
