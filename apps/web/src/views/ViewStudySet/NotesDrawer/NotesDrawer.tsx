import { useCallback, useEffect, useRef } from "react";
import {
  Close as CloseIcon,
  Search as SearchIcon,
  Sort as SortIcon,
  StickyNote2 as NoteIcon,
} from "@mui/icons-material";
import {
  Badge,
  Box,
  IconButton,
  InputAdornment,
  Menu,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material/";
import useCustomMutation from "hooks/useCustomMutation";
import { OpenCardNotes, Studyset, UUID } from "shared/types";
import { useMemo, useState } from "react";
import {
  useCreateNote,
  useEditNote,
  useUpdateStudyset,
} from "state/api/studysetsAPI";
import { failedText, useNoteEdits } from "state/stores/noteEdits";
import { NotesCardList } from "./NotesCard";
import { EmptyStateBox } from "./styles";
import SidePanel from "../SidePanel/SidePanel";
import { useTranslation } from "react-i18next";

type Props = {
  selectedStudyset: Studyset;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const NotesDrawer = (props: Props) => {
  const { selectedStudyset, open, onOpenChange } = props;
  const { t } = useTranslation();

  const {
    studysetUUID = "",
    metadata: { notesDrawerPosition = "right" } = {},
  } = selectedStudyset || {};

  const [openNotes, setOpenNotes] = useState<OpenCardNotes>(new Set());
  const [currentEditKey, setCurrentEditKey] = useState<string>("");
  const [sortAnchorEl, setSortAnchorEl] = useState<null | HTMLElement>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const lastSearchQueryRef = useRef<string>("");

  const [noteActionsStack, setNoteActionsStack] = useState([]);

  const sortMenuOpen = Boolean(sortAnchorEl);
  const notesSortBy = selectedStudyset?.metadata?.notesSortBy || "cardOrder";
  const notesSortDirection =
    selectedStudyset?.metadata?.notesSortDirection || "asc";

  const {
    mutate: createNote,
    isLoading: isCreateNoteLoading,
    isSuccess: isCreateNoteSuccess,
    isError: isCreateNoteError,
  } = useCustomMutation({
    mutation: useCreateNote,
    successMessage: t("notesDrawer.addSuccess"),
    errorMessage: false,
  });

  const {
    mutate: editNote,
    isLoading: isEditNoteLoading,
    isSuccess: isEditNoteSuccess,
    isError: isEditNoteError,
  } = useCustomMutation({
    mutation: useEditNote,
    successMessage: t("notesDrawer.editSuccess"),
    errorMessage: false,
  });

  const { mutate: updateStudyset } = useUpdateStudyset();

  const rows = useMemo(() => {
    const numbered = (selectedStudyset?.cards ?? []).map((card, index) => ({
      card,
      cardNumber: index + 1,
    }));
    if (!searchQuery.trim()) return numbered;
    const query = searchQuery.toLowerCase();
    return numbered.filter(({ card }) =>
      card.notes.some((note) => note.text?.toLowerCase().includes(query)),
    );
  }, [selectedStudyset?.cards, searchQuery]);

  // Auto-expand cards that match search (only when search query changes)
  useEffect(() => {
    if (searchQuery.trim() && searchQuery !== lastSearchQueryRef.current) {
      const matchingUUIDs = new Set(rows.map(({ card }) => card.cardUUID));
      setOpenNotes(matchingUUIDs);
      lastSearchQueryRef.current = searchQuery;
    }
  }, [searchQuery, rows]);

  const handleSortMenuOpen = (event: React.MouseEvent<HTMLElement>) => {
    setSortAnchorEl(event.currentTarget);
  };

  const handleSortMenuClose = () => {
    setSortAnchorEl(null);
  };

  const handleSortChange = (sortBy: string, direction: string) => {
    updateStudyset({
      studysetUUID,
      updates: {
        notesSortBy: sortBy,
        notesSortDirection: direction,
      },
      isMetadataUpdate: true,
    });
    handleSortMenuClose();
  };

  /**
   * Toggle the notes for this card being open
   * @returns {void}
   */
  const toggleNotesOpen = useCallback((uuid: UUID, isExpanded: boolean) => {
    setOpenNotes((open) => {
      const newOpenNotes = new Set(open);
      isExpanded ? newOpenNotes.add(uuid) : newOpenNotes.delete(uuid);
      return newOpenNotes;
    });
  }, []);

  const handleEditingNoteToggle = useCallback((uuid: UUID) => {
    setCurrentEditKey((current) => (uuid === current ? "" : uuid));
  }, []);

  const handleEditNoteBlur = useCallback(
    ({
      cardUUID,
      noteUUID,
      currentValue,
      openedValue,
      editedValue,
    }: {
      cardUUID: UUID;
      noteUUID: UUID;
      currentValue: string;
      openedValue: string;
      editedValue: string;
    }) => {
      handleEditingNoteToggle(noteUUID);
      const { byNote, discardFailed } = useNoteEdits.getState();
      // Not compared with the current text alone: that can change while the
      // field is open, and an untouched field must not overwrite it.
      const isTouched = editedValue !== openedValue;
      // The set can still hold unsaved text while another save is running, so
      // matching it doesn't mean the text was saved.
      if (
        editedValue === failedText(byNote[noteUUID]) ||
        (isTouched && editedValue !== currentValue)
      ) {
        editNote({
          studysetUUID,
          cardUUID,
          noteUUID,
          text: editedValue,
        });
      } else if (isTouched) {
        discardFailed(noteUUID);
      }
    },
    [studysetUUID, editNote, handleEditingNoteToggle],
  );

  const handleCreateNote = useCallback(
    (cardUUID: UUID) => createNote({ studysetUUID, cardUUID }),
    [studysetUUID, createNote],
  );

  return (
    <SidePanel
      side={notesDrawerPosition}
      open={open}
      onOpenChange={onOpenChange}
      title={t("notesDrawer.title")}
      icon={<NoteIcon />}
      closeLabel={t("notesDrawer.closeNotesDrawer")}
      unmountOnClose
      actions={
        <Tooltip title={t("notesDrawer.sortNotes")}>
          <IconButton onClick={handleSortMenuOpen} size="small">
            <SortIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      }
    >
      {/* Search Bar */}
      <Box sx={{ px: 2, mb: "1rem" }}>
        <TextField
          fullWidth
          size="small"
          placeholder={t("notesDrawer.searchPlaceholder")}
          inputProps={{
            "aria-label": t("notesDrawer.searchLabel"),
          }}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          sx={{
            "& .MuiOutlinedInput-root": {
              fontSize: "0.875rem",
              height: "36px",
            },
          }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" sx={{ color: "text.secondary" }} />
              </InputAdornment>
            ),
            endAdornment: searchQuery ? (
              <InputAdornment position="end">
                <IconButton
                  aria-label={t("notesDrawer.clearSearch")}
                  size="small"
                  onClick={() => setSearchQuery("")}
                  sx={{ p: 0 }}
                >
                  <CloseIcon
                    fontSize="small"
                    sx={{ color: "text.secondary" }}
                  />
                </IconButton>
              </InputAdornment>
            ) : null,
          }}
        />
      </Box>

      {/* Sort Menu */}
      <Menu
        anchorEl={sortAnchorEl}
        open={sortMenuOpen}
        onClose={handleSortMenuClose}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <MenuItem onClick={() => handleSortChange("alphabetical", "asc")}>
          {t("notesDrawer.aToZ")}
        </MenuItem>
        <MenuItem onClick={() => handleSortChange("alphabetical", "desc")}>
          {t("notesDrawer.zToA")}
        </MenuItem>
        <MenuItem onClick={() => handleSortChange("date", "desc")}>
          {t("notesDrawer.newestFirst")}
        </MenuItem>
        <MenuItem onClick={() => handleSortChange("date", "asc")}>
          {t("notesDrawer.oldestFirst")}
        </MenuItem>
        <MenuItem onClick={() => handleSortChange("cardOrder", "asc")}>
          {t("notesDrawer.cardOrderAsc")}
        </MenuItem>
        <MenuItem onClick={() => handleSortChange("cardOrder", "desc")}>
          {t("notesDrawer.cardOrderDesc")}
        </MenuItem>
      </Menu>

      {rows.length > 0 ? (
        <Box sx={{ px: 2, pb: "1rem" }}>
          <NotesCardList
            key={studysetUUID}
            rows={rows}
            openNotes={openNotes}
            studysetUUID={studysetUUID}
            editKey={currentEditKey}
            sortBy={notesSortBy}
            sortDirection={notesSortDirection}
            isCreating={isCreateNoteLoading}
            onToggle={toggleNotesOpen}
            onEditToggle={handleEditingNoteToggle}
            onEditBlur={handleEditNoteBlur}
            onCreate={handleCreateNote}
          />
        </Box>
      ) : searchQuery ? (
        <EmptyStateBox sx={{ mt: "2rem" }}>
          <SearchIcon sx={{ fontSize: "3rem", opacity: 0.2, mb: "1rem" }} />
          <Typography variant="h6" component="p" color="text.secondary">
            No notes found
          </Typography>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mt: "0.5rem" }}
          >
            Try a different search term
          </Typography>
        </EmptyStateBox>
      ) : (
        <EmptyStateBox sx={{ mt: "2rem" }}>
          <NoteIcon sx={{ fontSize: "3rem", opacity: 0.2, mb: "1rem" }} />
          <Typography variant="h6" component="p" color="text.secondary">
            {t("notesDrawer.noCardsInSet")}
          </Typography>
        </EmptyStateBox>
      )}
    </SidePanel>
  );
};

export default NotesDrawer;
