import { AddCircleOutline as AddIcon, ArrowBack, Edit as EditIcon, LocalOffer } from "@mui/icons-material/";
import {
  Alert,
  Button,
  Chip,
  Container,
  IconButton,
  Skeleton,
  Tooltip,
  Typography,
  Box,
  useMediaQuery,
} from "@mui/material/";
import { useTheme } from "theme/useTheme";
import { BoldTypography } from "styles/AppStyles";
import ScrollToTopFab from "components/ScrollToTopFab/ScrollToTopFab";
import SetCredit from "components/SetCredit/SetCredit";
import useAIAllowed from "hooks/useAIAllowed";
import useBrowserTitle from "hooks/useBrowserTitle";
import useFilterViewCards from "hooks/useFilterViewCards";
import useFooterOverlap from "hooks/useFooterOverlap";
import useSortViewCards from "hooks/useSortViewCards";
import SaveAnnouncement from "./SaveAnnouncement";
import { SortDirection, Studyset } from "shared/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  useGetAllStudysets,
  useGetStudyset,
  useUpdateStudyset,
} from "state/api/studysetsAPI";
import { useAIChatEnabled } from "state/api/aiAPI";
import { isHttpStatus } from "state/api/apiClient";
import { useGetUser } from "state/api/usersAPI";
import {
  DEFAULT_CATEGORIES,
  SORT_DIRECTIONS,
  VIEW_SET_DIALOGS,
  DEFAULT_USER_RESPONSE,
  NOTES_DRAWER_INITIAL_APPEARANCE,
  VIEWSET_LAYOUTS,
} from "shared/constants";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import DownloadSetModal from "./DownloadSetModal/DownloadSetModal";
import ManageCategoriesDialog from "./ManageCategoriesDialog/ManageCategoriesDialog";
import NotificationsDialog from "./NotificationsDialog/NotificationsDialog";
import PrintDialog from "./PrintDialog/PrintDialog";
import StudysetActions from "./StudysetActions/StudysetActions";
import StudysetSettings from "./StudysetSettings/StudysetSettings";
import ViewStudySetCard from "./ViewStudySetCard";
import ViewStudySetCardGrid from "./ViewStudySetCardGrid";
import ViewStudysetFilters from "./ViewStudysetFilters/ViewStudysetFilters";
import StudyModesGrid from "./StudyModesGrid/StudyModesGrid";
import {
  NoCardsMessage,
  ViewCardsGridContainer,
  StudyModesSection,
  StudysetDescription,
  StudysetInfo,
  UpdateCardsButton,
  ViewFlashsetPaper,
  ViewStudysetContainer,
  ViewStudysetHeader,
  ViewStudysetPage,
} from "./styles";
import NotesDrawer from "./NotesDrawer/NotesDrawer";
import AIChatPanel from "./AIChatPanel/AIChatPanel";
import PublicStudySet from "views/PublicStudySet/PublicStudySet";
import ClassStudySet from "views/ClassStudySet/ClassStudySet";
import { LoadingIndicator } from "shared/components";
import { useSession } from "shared/auth/session/SessionProvider";
import { useTeacherStatus } from "state/api/teacherAPI";
import {
  pickClassSet,
  useCachedClassSet,
  useClassStudyset,
} from "state/local/hooks/useClassStudyset";
import {
  canUseOfflineCopy,
  useOfflineSet,
} from "state/local/hooks/useOfflineSet";
import { useViewSetsStore } from "state/stores/viewSets";
import { cardFilterFromTab } from "shared/utilities/studyCardFilter";
import { useAIChatStore } from "state/stores/aiChat";
import { useGlobalStore } from "state/stores/global";

type Props = {};

// A set outside the caller's library: a class set when one of their classes
// shares it (and classes are on), else the public view.
const OutsideLibrarySet = ({ studysetUUID }: { studysetUUID: string }) => {
  const { data: teacher, isLoading } = useTeacherStatus();
  const classesOn = teacher?.enabled === true;
  const classSet = useClassStudyset(studysetUUID, classesOn);
  // isLoading, not isPending: a status query paused offline stays pending.
  if (isLoading || (classesOn && classSet.isPending)) {
    return <LoadingIndicator />;
  }
  if (classSet.data) return <ClassStudySet studyset={classSet.data} />;
  return <PublicStudySet showSignupCta={false} />;
};

// A set known to be a class set: cached on this device, or opened from a
// class's Sets tab.
const ClassStudySetRoute = ({ studysetUUID }: { studysetUUID: string }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const userId = useSession().user?.id;
  const fresh = useClassStudyset(studysetUUID, true);
  const cached = useCachedClassSet(studysetUUID);
  const ownCopy = useOfflineSet(studysetUUID, canUseOfflineCopy(fresh));

  if (fresh.data === null) return <OwnedStudySet />;
  const set = pickClassSet(fresh.data, cached.data);
  if (set && set.userUUID === userId) return <OwnedStudySet />;
  if (set) return <ClassStudySet studyset={set} />;
  // Offline, your own set opened from a class: only OwnedStudySet reads its
  // device copy (#298). The loading branch keeps the error below from
  // flashing while the copy is read.
  if (ownCopy.data) return <OwnedStudySet />;
  if (ownCopy.isLoading) return <LoadingIndicator />;
  if (fresh.isPending) return <LoadingIndicator />;
  return (
    <Container maxWidth="sm" sx={{ py: 4 }}>
      <Alert severity="error" role="alert">
        {t("classSet.loadFailed")}
      </Alert>
      <Button
        startIcon={<ArrowBack />}
        onClick={() => navigate(-1)}
        sx={{ mt: 2 }}
      >
        {t("classSet.back")}
      </Button>
    </Container>
  );
};

const ViewStudySet = () => {
  const { id: studysetUUID = "" } = useParams();
  const location = useLocation();
  const fromClass =
    (location.state as { classId?: string } | null)?.classId != null;
  const probe = useCachedClassSet(studysetUUID);
  let page;
  if (probe.isLoading) page = <LoadingIndicator />;
  else if (probe.data || fromClass) {
    page = <ClassStudySetRoute studysetUUID={studysetUUID} />;
  } else page = <OwnedStudySet />;
  // Outside the branches, so the status region stays mounted while the page
  // swaps the loading indicator for the set.
  return (
    <>
      <SaveAnnouncement />
      {page}
    </>
  );
};

const OwnedStudySet = (props: Props) => {
  /* Hooks / Redux */
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id: studysetUUID = "" } = useParams();
  const { muiTheme } = useTheme();
  // The notes panel only reserves layout space (rather than overlaying) once
  // the screen is wide enough for the permanent side panel.
  const isWideScreen = useMediaQuery(muiTheme.breakpoints.up("lg"));

  const { setLabelsDialogProps } = useGlobalStore();
  const { selectedDialog, setSelectedDialog } = useViewSetsStore();

  const { data: userData = DEFAULT_USER_RESPONSE } = useGetUser();
  const { labels = [], userUUID = "" } = userData.user ?? {};

  /* Skip option prevents hook from running when userUUID is undefined */
  const { data: studysetsResponse, isLoading: isGetAllStudysetsLoading } =
    useGetAllStudysets();
  const studysets = studysetsResponse?.studysets ?? [];

  // Always refetch on mount so the lastViewed gate below never trusts a cached
  // copy of a set that has since been deleted. networkMode 'always': after an
  // offline event a paused read would never fail, so the device copy would
  // never show.
  // A focus refetch after a 404 clears the error while it loads, which would
  // unmount the public view below along with an open report dialog.
  const serverRead = useGetStudyset(
    { studysetUUID },
    {
      refetchOnMount: "always",
      networkMode: "always",
      refetchOnWindowFocus: (query) => !isHttpStatus(query.state.error, 404),
    },
  );
  // With no network, the copy saved on this device the last time the set
  // loaded (#298).
  const offlineFallback = canUseOfflineCopy(serverRead);
  const offlineCopy = useOfflineSet(studysetUUID, offlineFallback);
  const deviceCopy = offlineFallback
    ? (offlineCopy.data ?? undefined)
    : undefined;
  const studysetResponse =
    serverRead.data ?? (deviceCopy && { studyset: deviceCopy });
  const isStudySetLoading =
    !studysetResponse &&
    (serverRead.isLoading || (offlineFallback && offlineCopy.isLoading));
  const selectedStudyset = studysetResponse?.studyset ?? ({} as Studyset);
  // The device copy never counts as loaded, so the lastViewed and layout
  // writes only follow a server read.
  const isOwnedSetLoaded =
    serverRead.isSuccess &&
    serverRead.isFetchedAfterMount &&
    serverRead.data?.studyset?.studysetUUID === studysetUUID;
  // Someone else's set (or a missing one): show the read-only public view (#133).
  const isOutsideLibrary = isHttpStatus(serverRead.error, 404);

  const { mutate: updateStudySet } = useUpdateStudyset();
  // lastViewed is a background write the user didn't ask for, so it fails
  // quietly.
  const { mutate: recordLastViewed } = useUpdateStudyset({ errorToast: false });

  useBrowserTitle(selectedStudyset?.title ?? "");

  const lastViewedRecordedFor = useRef<string | null>(null);
  const studyModeIconStyle = {
    fontSize: "5rem",
  };

  const [selectedStudyMode, setSelectedStudyMode] = useState("");

  const [selectedTab, setSelectedTab] = useState(DEFAULT_CATEGORIES.ALL);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSort, setSelectedSort] = useState<string>("");
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    SORT_DIRECTIONS.ASC,
  );
  const [isNotesDrawerHidden, setIsNotesDrawerHidden] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<string>(
    selectedStudyset?.metadata?.viewSetLayout ?? VIEWSET_LAYOUTS.LIST,
  );

  // The owner fetch only returns sets in the caller's library; an update for
  // any other id upserts an empty stub into it (#127).
  useEffect(() => {
    if (!studysetUUID || !isOwnedSetLoaded) return;
    if (lastViewedRecordedFor.current === studysetUUID) return;
    recordLastViewed({
      studysetUUID,
      updates: { lastViewed: new Date().toISOString() },
    });
    lastViewedRecordedFor.current = studysetUUID;
  }, [studysetUUID, isOwnedSetLoaded]);

  // Sync drawer initial state from metadata. On narrow screens the drawer is a
  // temporary overlay, so keep it closed on load instead of covering the page.
  useEffect(() => {
    if (selectedStudyset?.metadata?.notesDrawerInitial) {
      const shouldBeHidden =
        selectedStudyset.metadata.notesDrawerInitial ===
        NOTES_DRAWER_INITIAL_APPEARANCE.CLOSED;
      setIsNotesDrawerHidden(isWideScreen ? shouldBeHidden : true);
    }
  }, [selectedStudyset?.metadata?.notesDrawerInitial, isWideScreen]);

  // The notes and AI panels are viewport-fixed; keep them above the footer.
  useFooterOverlap();

  useEffect(() => {
    setSearchTerm("");
  }, [studysetUUID]);

  // Sync view mode from metadata
  useEffect(() => {
    setViewMode(
      selectedStudyset?.metadata?.viewSetLayout ?? VIEWSET_LAYOUTS.LIST,
    );
  }, [studysetUUID, selectedStudyset?.metadata?.viewSetLayout]);

  // Saved on the pick itself, not whenever viewMode changes, so opening a set
  // never writes to it (#197).
  const handleViewModeChange = (newViewMode: string) => {
    setViewMode(newViewMode);
    if (isOwnedSetLoaded) updateMetadataField("viewSetLayout", newViewMode);
  };

  const updateMetadataField = (property: string, newValue: any) => {
    updateStudySet({
      studysetUUID,
      updates: {
        [property]: newValue,
      },
      isMetadataUpdate: true,
    });
  };

  const handleBackClick = () => {
    navigate("/");
  };

  const sortedViewFlashCards = useSortViewCards({
    selectedSort,
    sortDirection,
    studyset: selectedStudyset,
  });

  const filteredViewFlashCards = useFilterViewCards({
    selectedTab,
    sortedViewFlashCards,
    searchTerm,
  });

  // Keyed by card, not UUID: older sets can hold cards that share one (#382).
  const cardPositions = useMemo(
    () => new Map(sortedViewFlashCards.map((card, index) => [card, index])),
    [sortedViewFlashCards],
  );

  /* #region Drag and Drop */
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const cards = selectedStudyset.cards ?? [];
      const oldIndex = cards.findIndex((item) => item.cardUUID === active.id);
      const newIndex = cards.findIndex((item) => item.cardUUID === over.id);

      const reorderedCards = arrayMove(cards, oldIndex, newIndex);

      updateStudySet({
        studysetUUID,
        updates: {
          cards: reorderedCards,
        },
        base: selectedStudyset,
      });
    }
  };
  // #endregion

  const showManageLabelsDialog = () => {
    setLabelsDialogProps({
      open: true,
      studysetUUID: selectedStudyset.studysetUUID ?? "",
    });
  };

  const onDialogClose = () => {
    setSelectedDialog("");
  };

  const handleUpdateCards = () => {
    navigate(`/edit/${studysetUUID}`);
  };

  const notesDrawerPosition =
    selectedStudyset?.metadata?.notesDrawerPosition || "right";
  // The AI panel docks on the opposite side from the notes drawer.
  const aiPanelPosition = notesDrawerPosition === "right" ? "left" : "right";
  const { isOpen: isAIPanelOpen } = useAIChatStore();
  const aiEnabled = useAIChatEnabled();
  const aiAllowed = useAIAllowed(selectedStudyset);
  // Below `lg` the drawer is a temporary overlay, so it reserves no space and
  // we fall back to the page's own responsive padding (undefined = inherit).
  const drawerOpenPadding = { xs: undefined, lg: "27.5rem" };
  const drawerClosedPadding = { xs: undefined, sm: "3rem", lg: "4rem" };
  const basePadding = { xs: undefined, lg: "2rem" };

  const getPadding = () => {
    let paddingLeft = isNotesDrawerHidden
      ? drawerClosedPadding
      : notesDrawerPosition === "left"
        ? drawerOpenPadding
        : basePadding;
    let paddingRight = isNotesDrawerHidden
      ? drawerClosedPadding
      : notesDrawerPosition === "right"
        ? drawerOpenPadding
        : basePadding;

    // Reserve space for the AI panel on its docked side when open.
    if (isAIPanelOpen && aiAllowed) {
      if (aiPanelPosition === "left") paddingLeft = drawerOpenPadding;
      else paddingRight = drawerOpenPadding;
    }

    return { paddingLeft, paddingRight };
  };

  const padding = getPadding();

  if (isOutsideLibrary) {
    return <OutsideLibrarySet studysetUUID={studysetUUID} />;
  }

  return (
    <>
      <ViewStudysetPage
        className="view-set-page"
        viewMode={viewMode as "list" | "grid"}
        sx={{
          ...padding,
        }}
      >
        {deviceCopy && (
          // status, not MUI's default alert: the notice isn't urgent.
          <Alert severity="info" role="status" sx={{ mb: 2 }}>
            {t("viewStudySet.offlineCopy")}
          </Alert>
        )}
        <ViewFlashsetPaper elevation={6}>
          <ViewStudysetContainer>
            <ViewStudysetHeader id="viewStudysetHeader">
              <StudysetInfo>
                <Button
                  onClick={handleBackClick}
                  startIcon={<ArrowBack color="primary" />}
                  // StudysetInfo clips overflow, and this sits in its corner.
                  sx={{ '&.Mui-focusVisible': { outlineOffset: '-3px' } }}
                >
                  {t("viewStudySet.backToStudySets")}
                </Button>
                {(isStudySetLoading || studysetResponse) && (
                  <BoldTypography
                    variant="h5"
                    component="h1"
                    sx={{
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {isStudySetLoading ? (
                      <Skeleton />
                    ) : (
                      selectedStudyset.title?.trim() || t("home.untitledSet")
                    )}
                  </BoldTypography>
                )}
                {(isStudySetLoading || selectedStudyset?.username) && (
                  <Typography variant="subtitle1" component="p">
                    {isStudySetLoading ? (
                      <Skeleton />
                    ) : (
                      <>
                        {t("viewStudySet.createdBy", {
                          username: selectedStudyset?.username,
                        })}
                      </>
                    )}
                  </Typography>
                )}
                <StudysetDescription variant="body1">
                  {isStudySetLoading ? (
                    <Skeleton />
                  ) : (
                    <>{selectedStudyset?.description}</>
                  )}
                </StudysetDescription>
                <SetCredit credits={selectedStudyset.credits} sx={{ mt: 1 }} />
                {aiEnabled && !aiAllowed && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    {t("setCredit.aiOff")}
                  </Typography>
                )}
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    flexWrap: "wrap",
                    mt: "1rem",
                    mb: "1rem",
                  }}
                >
                  <Tooltip
                    title={t("viewStudySet.manageLabels")}
                    placement="right"
                  >
                    <IconButton
                      size="small"
                      color="primary"
                      aria-label={t("viewStudySet.manageLabels")}
                      onClick={showManageLabelsDialog}
                      // StudysetInfo clips overflow, and this sits at its edge.
                      sx={{ "&.Mui-focusVisible": { outlineOffset: "-3px" } }}
                    >
                      <LocalOffer sx={{ fontSize: "1.25rem" }} />
                    </IconButton>
                  </Tooltip>
                  {selectedStudyset?.labels?.length > 0 ? (
                    selectedStudyset.labels.map((label, index) => (
                      <Chip key={index} label={label} variant="outlined" />
                    ))
                  ) : (
                    <Chip
                      label={t("viewStudySet.noLabelsSelected")}
                      color="error"
                      variant="outlined"
                    />
                  )}
                </Box>
                <StudysetActions
                  updateMetadataField={updateMetadataField}
                  selectedStudyset={selectedStudyset}
                />
              </StudysetInfo>
              <StudyModesSection>
                <StudyModesGrid
                  studysetUUID={studysetUUID}
                  cards={selectedStudyset?.cards ?? []}
                  cardFilter={cardFilterFromTab(selectedTab)}
                />
              </StudyModesSection>
            </ViewStudysetHeader>
          </ViewStudysetContainer>
        </ViewFlashsetPaper>
        <ViewStudysetFilters
          selectedTab={selectedTab}
          setSelectedTab={setSelectedTab}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          selectedSort={selectedSort}
          setSelectedSort={setSelectedSort}
          selectedStudyset={selectedStudyset}
          setSortDirection={setSortDirection}
          sortDirection={sortDirection}
          viewMode={viewMode}
          setViewMode={handleViewModeChange}
          cardCount={selectedStudyset?.cards?.length ?? 0}
          cardCountVisible={selectedStudyset?.metadata?.cardCountVisible}
        />
        {/* Testing out virtual scrolling */}
        {/* <Virtuoso
                style={{
                    height: "20rem",
                }}
                totalCount={filteredViewFlashCards.length}
            /> */}
        {filteredViewFlashCards.length === 0 &&
        (selectedStudyset.cards?.length ?? 0) > 0 &&
        searchTerm.trim() ? (
          <NoCardsMessage role="status">{t("viewStudySet.noCardsSearch")}</NoCardsMessage>
        ) : filteredViewFlashCards.length === 0 &&
        selectedTab !== DEFAULT_CATEGORIES.ALL ? (
          <NoCardsMessage>{t("viewStudySet.noCardsCategory")}</NoCardsMessage>
        ) : filteredViewFlashCards.length === 0 ? (
          <NoCardsMessage>{t("viewStudySet.noCardsInSet")}</NoCardsMessage>
        ) : viewMode === VIEWSET_LAYOUTS.GRID ? (
          <ViewCardsGridContainer>
            {filteredViewFlashCards.map((card, index) => (
              <ViewStudySetCardGrid
                key={card.cardUUID}
                card={card}
                index={cardPositions.get(card) ?? index}
                selectedStudyset={selectedStudyset}
              />
            ))}
          </ViewCardsGridContainer>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={filteredViewFlashCards.map((card) => card.cardUUID)}
              strategy={verticalListSortingStrategy}
            >
              {filteredViewFlashCards.map((card, index) => {
                const { cardUUID } = card;
                return (
                  <ViewStudySetCard
                    key={cardUUID}
                    card={card}
                    index={cardPositions.get(card) ?? index}
                    selectedStudyset={selectedStudyset}
                  />
                );
              })}
            </SortableContext>
          </DndContext>
        )}
        <UpdateCardsButton
          variant="contained"
          onClick={handleUpdateCards}
          startIcon={
            selectedStudyset?.cards?.length === 0 ? (
              <AddIcon sx={{ fontSize: "1.5rem" }} />
            ) : (
              <EditIcon sx={{ fontSize: "1.5rem" }} />
            )
          }
        >
          {selectedStudyset?.cards?.length === 0
            ? t("viewStudySet.addCards")
            : t("viewStudySet.updateCards")}
        </UpdateCardsButton>
        <NotesDrawer
          selectedStudyset={selectedStudyset}
          isHidden={isNotesDrawerHidden}
          onToggle={setIsNotesDrawerHidden}
        />
        <AIChatPanel
          selectedStudyset={selectedStudyset}
          notesDrawerPosition={notesDrawerPosition as "left" | "right"}
        />
      </ViewStudysetPage>
      <NotificationsDialog
        open={selectedDialog === VIEW_SET_DIALOGS.NOTIFICATIONS}
        onClose={onDialogClose}
        studysetUUID={studysetUUID}
        studysetTitle={selectedStudyset?.title}
      />
      <DownloadSetModal
        open={selectedDialog === VIEW_SET_DIALOGS.DOWNLOAD}
        onClose={onDialogClose}
        studyset={selectedStudyset}
      />
      <ManageCategoriesDialog
        open={selectedDialog === VIEW_SET_DIALOGS.CATEGORIES}
        onClose={onDialogClose}
        selectedStudyset={selectedStudyset}
        studysets={studysets}
      />
      <StudysetSettings
        open={selectedDialog === VIEW_SET_DIALOGS.SETTINGS}
        onClose={onDialogClose}
        studyset={selectedStudyset}
      />
      <PrintDialog
        key={studysetUUID}
        open={selectedDialog === VIEW_SET_DIALOGS.PRINT}
        onClose={onDialogClose}
        studyset={selectedStudyset}
      />
      <ScrollToTopFab />
    </>
  );
};

export default ViewStudySet;
