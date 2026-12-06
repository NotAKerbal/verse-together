"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

export type NotebookPanelView = "log" | "notes";
export type EditorFocusRequest = { token: number; at: number; target: string | null };

export const DRAFT_FOCUS_TARGET = "draft";

export type NotebookShellContextValue = {
  canUseInsights: boolean;
  isMobileOpen: boolean;
  isPanelOpen: boolean;
  panelView: NotebookPanelView;
  isSheetOpen: boolean;
  editorFocus: EditorFocusRequest;
  setIsMobileOpen: (open: boolean) => void;
  setIsPanelOpen: (open: boolean) => void;
  restorePanelOpen: (open: boolean) => void;
  panelRequestCount: () => number;
  setPanelViewRaw: (view: NotebookPanelView) => void;
  setPanelView: (view: NotebookPanelView) => void;
  setSheetOpen: (open: boolean) => void;
  openPanel: (view: NotebookPanelView) => void;
  openBuilder: () => void;
  closeBuilder: () => void;
  toggleMobileBuilder: () => void;
  togglePanel: () => void;
  dismissMobile: () => void;
  requestEditorFocus: (target: string) => void;
  registerDraftEditor: (token: object) => () => void;
  isDraftEditorLive: (token: object) => boolean;
  hasLiveDraftEditors: () => boolean;
  markNavigation: () => void;
  navigationEpoch: () => number;
};

const NotebookShellContext = createContext<NotebookShellContextValue | null>(null);

export function NotebookShellProvider({ children }: { children: React.ReactNode }) {
  const canUseInsights = true;
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isPanelOpen, setPanelOpenState] = useState(false);
  const [panelView, setPanelViewRaw] = useState<NotebookPanelView>("notes");
  const [isSheetOpen, setSheetOpenRaw] = useState(false);
  const [editorFocus, setEditorFocus] = useState<EditorFocusRequest>({ token: 0, at: 0, target: null });

  const draftEditors = useRef(new Set<object>());
  const navigation = useRef(0);
  const panelRequests = useRef(0);

  const setIsPanelOpen = useCallback((open: boolean) => {
    panelRequests.current += 1;
    setPanelOpenState(open);
  }, []);
  const restorePanelOpen = useCallback((open: boolean) => setPanelOpenState(open), []);
  const panelRequestCount = useCallback(() => panelRequests.current, []);

  const markNavigation = useCallback(() => {
    navigation.current += 1;
  }, []);

  const navigationEpoch = useCallback(() => navigation.current, []);

  const setSheetOpen = useCallback(
    (open: boolean) => {
      if (!open) markNavigation();
      setSheetOpenRaw(open);
    },
    [markNavigation]
  );

  const setPanelView = useCallback(
    (view: NotebookPanelView) => {
      if (view !== "log") markNavigation();
      setPanelViewRaw(view);
    },
    [markNavigation]
  );

  const openPanel = useCallback((view: NotebookPanelView) => {
    setPanelViewRaw(view);
    setIsPanelOpen(true);
  }, [setIsPanelOpen]);

  const openBuilder = useCallback(() => {
    markNavigation();
    setPanelViewRaw("notes");
    setIsMobileOpen(true);
    setIsPanelOpen(true);
  }, [markNavigation, setIsPanelOpen]);

  const closeBuilder = useCallback(() => {
    markNavigation();
    setIsMobileOpen(false);
    setIsPanelOpen(false);
    setSheetOpenRaw(false);
  }, [markNavigation, setIsPanelOpen]);

  const toggleMobileBuilder = useCallback(() => {
    setIsMobileOpen((prev) => !prev);
  }, []);

  const togglePanel = useCallback(() => {
    if (isPanelOpen) markNavigation();
    setIsPanelOpen(!isPanelOpen);
  }, [isPanelOpen, markNavigation, setIsPanelOpen]);

  const dismissMobile = useCallback(() => {
    setIsMobileOpen(false);
  }, []);

  const requestEditorFocus = useCallback(
    (target: string) => setEditorFocus((current) => ({ token: current.token + 1, at: Date.now(), target })),
    []
  );

  const registerDraftEditor = useCallback((token: object) => {
    draftEditors.current.add(token);
    return () => {
      draftEditors.current.delete(token);
    };
  }, []);

  const isDraftEditorLive = useCallback((token: object) => draftEditors.current.has(token), []);
  const hasLiveDraftEditors = useCallback(() => draftEditors.current.size > 0, []);

  const value = useMemo<NotebookShellContextValue>(
    () => ({
      canUseInsights,
      isMobileOpen,
      isPanelOpen,
      panelView,
      isSheetOpen,
      editorFocus,
      setIsMobileOpen,
      setIsPanelOpen,
      restorePanelOpen,
      panelRequestCount,
      setPanelViewRaw,
      setPanelView,
      setSheetOpen,
      openPanel,
      openBuilder,
      closeBuilder,
      toggleMobileBuilder,
      togglePanel,
      dismissMobile,
      requestEditorFocus,
      registerDraftEditor,
      isDraftEditorLive,
      hasLiveDraftEditors,
      markNavigation,
      navigationEpoch,
    }),
    [
      canUseInsights,
      isMobileOpen,
      isPanelOpen,
      panelView,
      isSheetOpen,
      editorFocus,
      setIsPanelOpen,
      restorePanelOpen,
      panelRequestCount,
      setPanelView,
      setSheetOpen,
      openPanel,
      openBuilder,
      closeBuilder,
      toggleMobileBuilder,
      togglePanel,
      dismissMobile,
      requestEditorFocus,
      registerDraftEditor,
      isDraftEditorLive,
      hasLiveDraftEditors,
      markNavigation,
      navigationEpoch,
    ]
  );

  return <NotebookShellContext.Provider value={value}>{children}</NotebookShellContext.Provider>;
}

export function useNotebookShell() {
  const ctx = useContext(NotebookShellContext);
  if (!ctx) throw new Error("useNotebookShell must be used within NotebookShellProvider");
  return ctx;
}
