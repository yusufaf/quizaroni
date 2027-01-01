import { ArrowBack, Edit as EditIcon } from "@mui/icons-material/";
import {
  Alert,
  Button,
  Container,
  Skeleton,
  Typography,
  useMediaQuery,
  GlobalStyles,
} from "@mui/material/";
import { useTheme } from "theme/useTheme";
import ScrollToTopFab from "components/ScrollToTopFab/ScrollToTopFab";
import useAIAllowed from "hooks/useAIAllowed";
import useBrowserTitle from "hooks/useBrowserTitle";
import useFilterViewCards from "hooks/useFilterViewCards";
import useFooterOverlap from "hooks/useFooterOverlap";
import useSortViewCards, { CardSortKey } from "hooks/useSortViewCards";
import SaveAnnouncement from "./SaveAnnouncement";
import { Card, SortDirection, Studyset } from "shared/types";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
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
import DownloadSetModal from "./DownloadSetModal/DownloadSetModal";
import ManageCategoriesDialog from "./ManageCategoriesDialog/ManageCategoriesDialog";
import NotificationsDialog from "./NotificationsDialog/NotificationsDialog";
import PrintDialog from "./PrintDialog/PrintDialog";
import StudysetActions from "./StudysetActions/StudysetActions";
import StudysetSettings from "./StudysetSettings/StudysetSettings";
import StudysetCards from "./StudysetCards";
import { useCardDisplay } from "./useCardDisplay";
import { useSaveCards } from "./useSaveCards";
import ViewStudysetFilters from "./ViewStudysetFilters/ViewStudysetFilters";
import SetDetails from "./SetDetails";
import StudyPanel from "./StudyPanel/StudyPanel";
import {
  CardsSection,
  NoCardsMessage,
  SetTitle,
  SetTop,
  TitleRow,
  UpdateCardsButton,
  ViewStudysetPage,
} from "./styles";
import NotesDrawer from "./NotesDrawer/NotesDrawer";
import AIChatPanel from "./AIChatPanel/AIChatPanel";
import { SidePanelTriggers, triggersScrollPadding } from "./SidePanel/styles";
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

// One array, so the panel does not recount on every render.
const NO_CARDS: Card[] = [];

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
  const { t } = useTranslation(["common", "study"]);
  const cardsHeadingId = useId();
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
  // Not after a failed read, which says nothing about the set.
  const isSetShown = isStudySetLoading || !!studysetResponse;
  // The device copy never counts as loaded, so the lastViewed and layout
  // writes only follow a server read.
  const isOwnedSetLoaded =
    serverRead.isSuccess &&
    serverRead.isFetchedAfterMount &&
    serverRead.data?.studyset?.studysetUUID === studysetUUID;
  // Someone else's set (or a missing one): show the read-only public view (#133).
  const isOutsideLibrary = isHttpStatus(serverRead.error, 404);
  // Your own share link opens your set, not the page others see.
  const ownSharedSetId = isOutsideLibrary
    ? studysets.find((set) => set.shareToken === studysetUUID)?.studysetUUID
    : undefined;
  useEffect(() => {
    if (ownSharedSetId) navigate(`/view/${ownSharedSetId}`, { replace: true });
  }, [ownSharedSetId]);

  const { mutate: updateStudySet } = useUpdateStudyset();
  // lastViewed is a background write the user didn't ask for, so it fails
  // quietly.
  const { mutate: recordLastViewed } = useUpdateStudyset({ errorToast: false });

  useBrowserTitle(selectedStudyset?.title ?? "");

  const lastViewedRecordedFor = useRef<string | null>(null);

  const [selectedTab, setSelectedTab] = useState(DEFAULT_CATEGORIES.ALL);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSort, setSelectedSort] = useState<CardSortKey>("");
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    SORT_DIRECTIONS.ASC,
  );
  const [isNotesOpen, setIsNotesOpen] = useState<boolean>(false);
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
      const startsOpen =
        selectedStudyset.metadata.notesDrawerInitial !==
        NOTES_DRAWER_INITIAL_APPEARANCE.CLOSED;
      setIsNotesOpen(isWideScreen && startsOpen);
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

  const updateMetadataField = useCallback(
    (property: string, newValue: any) => {
      updateStudySet({
        studysetUUID,
        updates: {
          [property]: newValue,
        },
        isMetadataUpdate: true,
      });
    },
    [studysetUUID, updateStudySet],
  );

  // Saved on the pick itself, not whenever viewMode changes, so opening a set
  // never writes to it (#197).
  const handleViewModeChange = useCallback(
    (newViewMode: string) => {
      setViewMode(newViewMode);
      if (isOwnedSetLoaded) updateMetadataField("viewSetLayout", newViewMode);
    },
    [isOwnedSetLoaded, updateMetadataField],
  );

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

  const cardFilter = cardFilterFromTab(selectedTab);

  // Keyed by card, not UUID: older sets can hold cards that share one (#382).
  const cardPositions = useMemo(
    () => new Map(sortedViewFlashCards.map((card, index) => [card, index])),
    [sortedViewFlashCards],
  );

  const saveCards = useSaveCards(selectedStudyset);
  const cardDisplay = useCardDisplay(selectedStudyset.metadata);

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
  const isAIPanelOpen = useAIChatStore((state) => state.isOpen);
  const aiEnabled = useAIChatEnabled();
  const aiAllowed = useAIAllowed(selectedStudyset);
  const openSides = {
    [notesDrawerPosition]: isNotesOpen,
    [aiPanelPosition]: isAIPanelOpen && aiAllowed,
  };
  // From `lg` up an open panel reserves its width and a closed one leaves room
  // for its tab. Below that the panels cover the page.
  const gutter = (side: "left" | "right") => ({
    xs: undefined,
    sm: "3rem",
    lg: openSides[side] ? "27.5rem" : "4rem",
  });

  if (ownSharedSetId) return null;
  if (isOutsideLibrary) {
    return <OutsideLibrarySet studysetUUID={studysetUUID} />;
  }

  return (
    <>
      <ViewStudysetPage
        className="view-set-page"
        sx={{
          paddingLeft: gutter("left"),
          paddingRight: gutter("right"),
        }}
      >
        {deviceCopy && (
          // status, not MUI's default alert: the notice isn't urgent.
          <Alert severity="info" role="status">
            {t("viewStudySet.offlineCopy")}
          </Alert>
        )}
        <SetTop>
          <div>
            <Button
              onClick={handleBackClick}
              startIcon={<ArrowBack color="primary" />}
              // Its icon lines up with the title below.
              sx={{ minHeight: "2.75rem", ml: "-0.25rem" }}
            >
              {t("viewStudySet.backToStudySets")}
            </Button>
            <TitleRow>
              {isSetShown && (
                <SetTitle variant="h4" component="h1">
                  {isStudySetLoading ? (
                    <Skeleton width="16rem" />
                  ) : (
                    selectedStudyset.title?.trim() || t("home.untitledSet")
                  )}
                </SetTitle>
              )}
              <StudysetActions selectedStudyset={selectedStudyset} />
            </TitleRow>
          </div>
          {isSetShown && (
            <>
              <StudyPanel
                studysetUUID={studysetUUID}
                cards={selectedStudyset.cards ?? NO_CARDS}
                cardFilter={cardFilter}
                hasCategories={(selectedStudyset.categories?.length ?? 0) > 0}
                isLoading={isStudySetLoading}
              />
              <SetDetails
                studyset={selectedStudyset}
                isLoading={isStudySetLoading}
                showAIOff={!!aiEnabled && !aiAllowed}
                onManageLabels={showManageLabelsDialog}
              />
            </>
          )}
        </SetTop>
        {/* Before the cards, so the keyboard reaches them first. */}
        <GlobalStyles styles={triggersScrollPadding} />
        <SidePanelTriggers>
          <NotesDrawer
            selectedStudyset={selectedStudyset}
            open={isNotesOpen}
            onOpenChange={setIsNotesOpen}
          />
          <AIChatPanel
            selectedStudyset={selectedStudyset}
            side={aiPanelPosition}
          />
        </SidePanelTriggers>
        <CardsSection aria-labelledby={isSetShown ? cardsHeadingId : undefined}>
          <ViewStudysetFilters
            selectedTab={selectedTab}
            setSelectedTab={setSelectedTab}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            selectedSort={selectedSort}
            setSelectedSort={setSelectedSort}
            categories={selectedStudyset?.categories}
            setSortDirection={setSortDirection}
            sortDirection={sortDirection}
            viewMode={viewMode}
            setViewMode={handleViewModeChange}
            cardCount={selectedStudyset?.cards?.length ?? 0}
            cardCountVisible={selectedStudyset?.metadata?.cardCountVisible}
            headingId={isSetShown ? cardsHeadingId : undefined}
          />
          {cardFilter.kind !== "all" && (
            <Typography variant="body2">
              {cardFilter.kind === "starred"
                ? t("study:scope.starred")
                : t("study:scope.category", { category: cardFilter.category })}
            </Typography>
          )}
          {filteredViewFlashCards.length === 0 &&
          (selectedStudyset.cards?.length ?? 0) > 0 &&
          searchTerm.trim() ? (
            <NoCardsMessage role="status">{t("viewStudySet.noCardsSearch")}</NoCardsMessage>
          ) : filteredViewFlashCards.length === 0 &&
          selectedTab !== DEFAULT_CATEGORIES.ALL ? (
            <NoCardsMessage>{t("viewStudySet.noCardsCategory")}</NoCardsMessage>
          ) : filteredViewFlashCards.length === 0 ? (
            <NoCardsMessage>{t("viewStudySet.noCardsInSet")}</NoCardsMessage>
          ) : (
            <StudysetCards
              // Another set or layout mounts new cards, so its batches start over.
              key={`${studysetUUID} ${viewMode}`}
              cards={filteredViewFlashCards}
              positions={cardPositions}
              viewMode={viewMode}
              display={cardDisplay}
              aiAllowed={aiAllowed}
              saveCards={saveCards}
            />
          )}
          {/* On an empty set, the study panel has Add Cards. */}
          {(selectedStudyset.cards?.length ?? 0) > 0 && (
            <UpdateCardsButton
              variant="outlined"
              onClick={handleUpdateCards}
              startIcon={<EditIcon />}
            >
              {t("viewStudySet.updateCards")}
            </UpdateCardsButton>
          )}
        </CardsSection>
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
      <ScrollToTopFab inGutter />
    </>
  );
};

export default ViewStudySet;
