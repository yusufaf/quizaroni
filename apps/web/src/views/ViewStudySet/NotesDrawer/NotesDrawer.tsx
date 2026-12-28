import { useCallback, useEffect, useRef } from "react";
import {
  Close as CloseIcon,
  MenuOpen as MenuOpenIcon,
  Search as SearchIcon,
  Sort as SortIcon,
  StickyNote2 as NoteIcon,
} from "@mui/icons-material";
import {
  Badge,
  Box,
  Fab,
  IconButton,
  InputAdornment,
  Menu,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material/";
import { useTheme } from "theme/useTheme";
import {
  BoldTypography,
  SimpleFlexContainer,
  SpacedFlexContainer,
} from "styles/AppStyles";
import CloseDialogButton from "components/StandardDialogTitle/StandardDialogTitle";
import useCustomMutation from "hooks/useCustomMutation";
import { OpenCardNotes, Studyset, UUID } from "shared/types";
import { useMemo, useState } from "react";
import {
  useCreateNote,
  useEditNote,
  useUpdateStudyset,
} from "state/api/studysetsAPI";
import { NOTES_DRAWER_INITIAL_APPEARANCE } from "shared/constants";
import { NotesCardList } from "./NotesCard";
import { StyledDrawer, EmptyStateBox } from "./styles";
import { useTranslation } from "react-i18next";

type Props = {
  selectedStudyset: Studyset;
  isHidden?: boolean;
  onToggle?: (hidden: boolean) => void;
};

const transitionDuration = 1000; //can also use theme.transitions.duration

const NotesDrawer = (props: Props) => {
  const { selectedStudyset, isHidden: externalHidden, onToggle } = props;
  const { t } = useTranslation();
  const { muiTheme } = useTheme();
  // Wide screens get the floating side panel; narrower ones get a temporary
  // drawer that slides over the content instead of overlapping it.
  const isWideScreen = useMediaQuery(muiTheme.breakpoints.up("lg"));

  const {
    studysetUUID = "",
    metadata: { notesDrawerInitial = "", notesDrawerPosition = "right" } = {},
  } = selectedStudyset || {};

  // Use external hidden state if provided, otherwise use internal state
  const [internalHidden, setInternalHidden] = useState<boolean>(
    notesDrawerInitial === NOTES_DRAWER_INITIAL_APPEARANCE.CLOSED,
  );

  const hidden = externalHidden !== undefined ? externalHidden : internalHidden;
  const setHidden = (value: boolean) => {
    if (onToggle) {
      onToggle(value);
    } else {
      setInternalHidden(value);
    }
  };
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
    successMessage: "Successfully created note",
    errorMessage: false,
  });

  const {
    mutate: editNote,
    isLoading: isEditNoteLoading,
    isSuccess: isEditNoteSuccess,
    isError: isEditNoteError,
  } = useCustomMutation({
    mutation: useEditNote,
    successMessage: "Successfully edited note",
    errorMessage: false,
  });

  const { mutate: updateStudyset } = useUpdateStudyset();

  const fabPosition = useMemo(() => {
    if (notesDrawerPosition === "right") {
      return { right: "1.5rem", top: "22rem" };
    }
    return { left: "1.5rem", top: "22rem" };
  }, [notesDrawerPosition]);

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

  const onClose = () => {
    setHidden(true);
  };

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
      editedValue,
    }: {
      cardUUID: UUID;
      noteUUID: UUID;
      currentValue: string;
      editedValue: string;
    }) => {
      handleEditingNoteToggle(noteUUID);
      if (currentValue !== editedValue) {
        editNote({
          studysetUUID,
          cardUUID,
          noteUUID,
          text: editedValue,
        });
      }
    },
    [studysetUUID, editNote, handleEditingNoteToggle],
  );

  const handleCreateNote = useCallback(
    (cardUUID: UUID) => createNote({ studysetUUID, cardUUID }),
    [studysetUUID, createNote],
  );

  return hidden ? (
    <>
      <Fab
        onClick={() => setHidden(false)}
        color="primary"
        size="small"
        aria-label={t("notesDrawer.openNotesDrawer")}
        title={t("notesDrawer.openNotesDrawer")}
        sx={{
          position: "fixed",
          ...fabPosition,
          backgroundColor: (theme) => theme.palette.other.accentFill.main,
          color: (theme) => theme.palette.other.accentFill.contrastText,
          "&:hover": {
            backgroundColor: (theme) => theme.palette.other.accentFill.hover,
          },
        }}
      >
        <MenuOpenIcon fontSize="medium" />
      </Fab>
    </>
  ) : (
    <StyledDrawer
      variant={isWideScreen ? "permanent" : "temporary"}
      anchor={notesDrawerPosition}
      open={true}
      onClose={onClose}
      isFloating={isWideScreen}
      ModalProps={{ keepMounted: true }}
      transitionDuration={{
        enter: transitionDuration,
        exit: transitionDuration,
      }}
    >
      <SpacedFlexContainer
        sx={{ mb: "0.5rem", pl: "1rem", pr: "1.5rem", pt: "1rem" }}
      >
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
          }}
        >
          <NoteIcon sx={{ color: "primary.main" }} />
          <BoldTypography variant="h5" component="h2">
            {t("notesDrawer.title")}
          </BoldTypography>
        </Box>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "0.25rem",
          }}
        >
          <Tooltip title={t("notesDrawer.sortNotes")}>
            <IconButton
              onClick={handleSortMenuOpen}
              size="small"
            >
              <SortIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <CloseDialogButton onClose={onClose} />
        </Box>
      </SpacedFlexContainer>

      {/* Search Bar */}
      <Box sx={{ pl: "0.5rem", pr: "1.5rem", mb: "1rem" }}>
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
        <Box sx={{ pl: "0.5rem", pr: "1.5rem", pb: "1rem" }}>
          <NotesCardList
            rows={rows}
            view={JSON.stringify([studysetUUID, searchQuery])}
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
    </StyledDrawer>
  );
};

export default NotesDrawer;
