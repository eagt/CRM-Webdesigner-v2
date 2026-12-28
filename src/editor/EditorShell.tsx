"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import {
  diffSpecs,
  publishFindings,
  reviewFinding,
  type MediaItem,
  type SiteSpec,
} from "@/spec";
import type { CommentThread } from "@/crm/review/comments";
import { SITE_HEADER_ID } from "@/crm/review/comments-limits";
import { numberThreads } from "@/crm/review/numbering";
import { CommentsStrip } from "./CommentsStrip";
import { CommentCard, type CommentActions } from "./CommentCard";
import { describeDiff } from "./diff-words";
import { mergeSpecs } from "./merge";
import { NewerVersionNotice, type NewerView } from "./NewerVersionNotice";
import { useNewerVersion } from "./use-newer-version";
import type { MediaEnv, MediaHost } from "./media-types";
import { DevicePicker } from "./DevicePicker";
import { DEFAULT_DEVICE, deviceWidth, type DeviceId } from "./devices";
import {
  clearDraft,
  draftIsCurrent,
  parseDraft,
  readDraftText,
  sameContent,
  writeDraft,
  type Draft,
} from "./drafts";
import {
  breakRun,
  canRedo,
  canUndo,
  commit,
  createHistory,
  redo,
  undo,
  type History,
} from "./history";
import { LogoPanel } from "./LogoPanel";
import {
  NavigationPanel,
  OnePageToggle,
  StickyHeaderToggle,
} from "./NavigationPanel";
import { PageList } from "./PageList";
import { AddPagePanel } from "./AddPagePanel";
import { SeoPanel } from "./SeoPanel";
import { setAtPath, stringLeaves, type TextTarget } from "./inline-edit";
import { TextStylePanel } from "./TextStylePanel";
import { TextBoxPanel } from "./TextBoxPanel";
import { applyBoxPatch, type TextBoxPatch } from "./text-box";
import {
  applyRunPatch,
  reconcileTextStyles,
  type TextRunPatch,
} from "./text-style";
import { PreviewPane } from "./PreviewPane";
import { DomainsPanel } from "./DomainsPanel";
import { PublishPanel } from "./PublishPanel";
import {
  FULL_RIGHTS,
  mayEditSection,
  type EditorRights,
} from "@/crm/save-permission";
import { GalleryPanel } from "./GalleryPanel";
import { BlogPanel } from "./BlogPanel";
import { Button } from "@/components/ui/button";
import { Gate, GateNote } from "./Gate";
import { HELP, TOGGLE } from "./editor-ui";
import { FoldPanel } from "./FoldPanel";
import { HeaderStylePanel } from "./HeaderStylePanel";
import { HEADER_SELECTION } from "./preview-dom";
import { DraftPrompt, SavePanel, UndoRedo, type DraftNote } from "./SavePanel";
import { statusText, type SaveStatus } from "./save-status";
import type { SaveHost } from "./save-types";
import type { LibraryType } from "./section-starter";
import { SectionLibrary } from "./SectionLibrary";
import { SectionList } from "./SectionList";
import { SectionPanel } from "./SectionPanel";
import { SiteLinks, type LeaveProblem } from "./SiteLinks";
import type { SiteLinksHost } from "./SiteLinks";
import { TemplatePanel } from "./TemplatePanel";
import { DesignMdPanel } from "./DesignMdPanel";
import { FontUploadPanel, type FontUpload } from "./FontUploadPanel";
import { TokenPanel } from "./TokenPanel";
import { VersionHistoryPanel, type RestoreResult } from "./VersionHistoryPanel";
import { VariantPicker } from "./VariantPicker";
import { pageEntries, sectionEntries } from "./outline";
import {
  addSection,
  canAdd,
  canMoveBy,
  changeVariant,
  moveSection,
  newMediaId,
  setHeaderStyle,
  setSectionStyle,
  type HeaderStylePatch,
  setTextBoxes,
  setTextStyles,
  setSectionVisible,
  updateMediaItem,
  updateSectionContent,
  type ContentResult,
  type EditRefusal,
  type SectionStylePatch,
} from "./transforms";
import {
  initialSelection,
  reconcile,
  selectPage,
  selectSection,
  type Selection,
} from "./state";
import { SECTION_TYPE_LABEL, UI, variantName } from "./strings";
import styles from "./editor.module.css";

export interface EditorShellProps {
  /** The current spec of the site. Validated by the host (the repository or a fixture). */
  spec: SiteSpec;
  /** The text of the section stylesheets, read on the server (`readSectionCss`). */
  sectionCss: readonly string[];
  /**
   * How files are sent (P4.4), or `null`/absent when this host cannot take
   * uploads (the library and video links still work).
   */
  mediaHost?: MediaHost | null;
  /**
   * How a version is saved and where drafts are kept (P4.7), or `null`/absent
   * when this host has no repository (the fixture): undo and redo still work,
   * saving is unavailable and says so.
   */
  saveHost?: SaveHost | null;
  fontUpload?: FontUpload | null;
  /**
   * Links to the answers screen and the account, and Sign out (P5.1a), or
   * `null`/absent where there is no session (the fixture): nothing shows.
   */
  siteLinks?: SiteLinksHost | null;
  /**
   * What this person may try (P5.7), from the same rights the server checks a
   * save against. Absent: everything is open (an administrator, and the fixed
   * example). A closed part is disabled and says why; the server refuses the
   * same changes whatever is sent.
   */
  rights?: EditorRights;
  /**
   * The open comments of the review, to handle here (agency only), or
   * `null`/absent: no strip. The host reads them for the person who is
   * signed in; a client never gets them.
   */
  comments?: {
    threads: CommentThread[];
    companyId: string;
    shownVersion: number;
    actions: CommentActions;
  } | null;
}

/** How long the draft waits after the last change before it is kept (ms). */
export const AUTOSAVE_DELAY_MS = 800;

/** The draft in storage changes only through this editor, so there is nothing to subscribe to. */
const subscribeToNothing = () => () => {};

/** A field where the browser's own undo must keep working. */
function isEditableTarget(target: EventTarget): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

/**
 * The editor shell (P4.1): the pages of a site, the sections of the selected
 * page, and a live preview of that page. It is a page of its own (`<main>`):
 * the host puts nothing around it. It reads nothing and writes nothing by
 * itself: the spec comes in as a prop, so where it is loaded from (a stored
 * site, a fixture) and who may see it are the host's to decide, and how a
 * version is written and where drafts are kept come in as `saveHost` (P4.7).
 *
 * Landmarks: `main`, a `navigation` for the pages, and a labelled region each
 * for the sections and the preview. "Skip to the preview" is the first
 * control. A change of selection is announced in a polite live region, and
 * focus is never moved by it: the person stays on the button they used.
 */
export function EditorShell({
  spec: initialSpec,
  sectionCss,
  mediaHost = null,
  saveHost = null,
  fontUpload = null,
  siteLinks = null,
  rights = FULL_RIGHTS,
  comments = null,
}: EditorShellProps) {
  // The draft is the history's present: the spec with the team's edits, in
  // memory (P4.2). Undo and redo move along the history (P4.7); a draft is
  // kept on the device by the autosave below; a version is written only by
  // "Save Version".
  const [history, setHistory] = useState<History>(() =>
    createHistory(initialSpec),
  );
  const spec = history.present;
  // The spec as last saved (or as loaded) and its version: what "unsaved" is measured against.
  const [saved, setSaved] = useState<SiteSpec>(initialSpec);
  const [version, setVersion] = useState<number | null>(
    saveHost?.version ?? null,
  );
  const [summary, setSummary] = useState("");
  const [summaryProblem, setSummaryProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The last save attempt's result, shown only while the draft is as it was then.
  const [result, setResult] = useState<{
    at: SiteSpec;
    status: SaveStatus;
  } | null>(null);
  // What the last autosave did, for the draft that was kept (`spec` identity).
  const [kept, setKept] = useState<{ spec: SiteSpec; ok: boolean } | null>(
    null,
  );
  // The found draft was restored or discarded: stop offering it.
  const [answered, setAnswered] = useState(false);
  // The newer version the person chose to keep editing past (P4.10).
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [combiningDraft, setCombiningDraft] = useState(false);
  const [combineNote, setCombineNote] = useState<{
    text: string;
    lines: string[];
  } | null>(null);
  // Focus goes to Undo in an effect, after the message it was on is gone.
  const [focusUndo, setFocusUndo] = useState(0);
  const undoRef = useRef<HTMLButtonElement>(null);
  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const focusAfterSave = useRef<HTMLElement | null>(null);
  // A different spec from the host (another site, a newer version) is a new
  // baseline: it replaces the draft and its history. React's way to reset state on a prop change.
  const [baseline, setBaseline] = useState<SiteSpec>(initialSpec);
  if (baseline !== initialSpec) {
    setBaseline(initialSpec);
    setHistory(createHistory(initialSpec));
    setSaved(initialSpec);
    setVersion(saveHost?.version ?? null);
    setResult(null);
    setKept(null);
    setAnswered(false);
    setDismissed(null);
    setCombineNote(null);
  }
  /** An edit: becomes the present. Edits with the same `key` in a row are one undo step. */
  const setDraft = useCallback((next: SiteSpec, key?: string) => {
    setHistory((current) => commit(current, next, key ?? null));
  }, []);
  const [chosen, setChosen] = useState<Selection>(() => initialSelection(spec));
  const [announcement, setAnnouncement] = useState("");
  const {
    newer,
    theirs,
    seen: seenNewer,
    check: checkNewer,
  } = useNewerVersion(saveHost, version, (found) =>
    setAnnouncement(UI.newer.found(found)),
  );
  useEffect(() => {
    if (focusUndo > 0) undoRef.current?.focus();
  }, [focusUndo]);
  // View state, not part of the spec: it never touches the draft (P4.6).
  const [device, setDevice] = useState<DeviceId>(DEFAULT_DEVICE);
  // The post open in the blog panel (P8.5b): view state, never in the spec.
  const [openPostId, setOpenPostId] = useState<string | null>(null);
  // X.14: the header was chosen in the preview. A count, so choosing it again
  // opens a closed panel; 0 is not chosen. View state, never in the spec.
  const [headerPick, setHeaderPick] = useState(0);
  const headerPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (headerPick > 0) {
      headerPanel.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [headerPick]);
  // The comments strip: the comment chosen, and the ones resolved here. View
  // state, never in the spec.
  const [activeComment, setActiveComment] = useState<string | null>(null);
  // Replies sent from the comment box, shown at once (the page is not read again).
  const [sentReplies, setSentReplies] = useState<Record<string, string[]>>({});
  const [resolvedHere, setResolvedHere] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const commentNumbers = useMemo(
    () => numberThreads(comments?.threads ?? []),
    [comments],
  );
  // P3.20a: which theme the preview shows, for a site with a dark theme.
  const [previewDark, setPreviewDark] = useState(false);
  const hasDarkTheme = spec.design.tokens.darkColors !== undefined;
  const ids = useId();
  const pagesId = `${ids}-pages`;
  const sectionsId = `${ids}-sections`;
  const previewId = `${ids}-preview`;

  // Repaired against the spec on every render, so a stale selection never shows.
  const selection = reconcile(spec, chosen);
  const pages = useMemo(() => pageEntries(spec), [spec]);
  const sections = useMemo(
    () => sectionEntries(spec, selection.pageId),
    [spec, selection.pageId],
  );
  const page = spec.pages.find(
    (candidate) => candidate.id === selection.pageId,
  );

  const openPage = (pageId: string) => {
    setHeaderPick(0);
    setHistory(breakRun);
    const next = selectPage(spec, selection, pageId);
    const target = spec.pages.find((candidate) => candidate.id === next.pageId);
    setChosen(next);
    if (target) {
      setAnnouncement(UI.pageSelected(target.title, target.sections.length));
    }
  };

  const openSection = (sectionId: string) => {
    setHeaderPick(0);
    setHistory(breakRun);
    // On a one-page site the preview shows every page: a section of another
    // page opens that page and selects the section.
    const owner = spec.pages.find((candidate) =>
      candidate.sections.some((section) => section.id === sectionId),
    );
    const from =
      owner && owner.id !== selection.pageId
        ? selectPage(spec, selection, owner.id)
        : selection;
    setChosen(selectSection(spec, from, sectionId));
    const index = sections.findIndex((section) => section.id === sectionId);
    const entry = sections[index];
    if (!entry) return;
    const say = entry.drawn ? UI.sectionSelected : UI.sectionSelectedNotShown;
    setAnnouncement(say(entry.label, index + 1, sections.length));
  };

  const sectionExists = (sectionId: string) =>
    spec.pages.some((p) => p.sections.some((x) => x.id === sectionId));

  /** A number in the comments strip: select what the comment is about. */
  const pickComment = (thread: CommentThread) => {
    setActiveComment(thread.id);
    if (thread.sectionId === SITE_HEADER_ID) {
      setHeaderPick((count) => count + 1);
      setAnnouncement(UI.headerStyle.selected);
    } else if (thread.sectionId && sectionExists(thread.sectionId)) {
      openSection(thread.sectionId);
    }
  };

  const labelOf = (sectionId: string) =>
    sections.find((section) => section.id === sectionId)?.label ?? "Section";

  const refusalText = (reason: EditRefusal) =>
    reason === "footer-last"
      ? UI.refusal.footerLast
      : reason === "unchanged"
        ? UI.refusal.unchanged
        : UI.refusal.other;

  /** Move to `toIndex` (its place in the list after the move). */
  const moveTo = (sectionId: string, toIndex: number) => {
    if (!page) return;
    const label = labelOf(sectionId);
    const result = moveSection(spec, page.id, sectionId, toIndex);
    if (!result.ok) {
      setAnnouncement(UI.notMoved(label, refusalText(result.reason)));
      return;
    }
    setDraft(result.spec);
    setAnnouncement(UI.moved(label, result.position, result.total));
  };

  const moveBy = (sectionId: string, step: -1 | 1) => {
    const from = sections.findIndex((section) => section.id === sectionId);
    if (from !== -1) moveTo(sectionId, from + step);
  };

  const dropOn = (draggedId: string, targetId: string) => {
    const to = sections.findIndex((section) => section.id === targetId);
    if (to !== -1) moveTo(draggedId, to);
  };

  const add = (type: LibraryType) => {
    if (!page) return;
    const result = addSection(spec, page.id, type, selection.sectionId);
    if (!result.ok) return;
    setDraft(result.spec);
    setChosen(selectSection(result.spec, selection, result.sectionId));
    setAnnouncement(
      UI.added(SECTION_TYPE_LABEL[type], result.position, result.total),
    );
  };

  const selectedEntry =
    sections.find((section) => section.id === selection.sectionId) ?? null;
  const selectedVariant =
    page?.sections.find((section) => section.id === selection.sectionId)
      ?.variant ?? null;

  const setVariant = (variant: string) => {
    if (!selectedEntry) return;
    const result = changeVariant(spec, selectedEntry.id, variant);
    if (!result.ok) return;
    setDraft(result.spec);
    setAnnouncement(
      UI.variantChanged(selectedEntry.label, variantName(variant)),
    );
  };

  const selectedSection =
    page?.sections.find((section) => section.id === selection.sectionId) ??
    null;
  const formContext = useMemo(
    () => ({
      pages: spec.pages.map(({ id, title }) => ({ id, title })),
    }),
    [spec.pages],
  );

  /** A change of copy from the form: into the draft when the schema accepts it. */
  const editContent = (
    sectionId: string,
    content: unknown,
    extra?: { addMedia?: MediaItem },
  ): ContentResult => {
    const result = updateSectionContent(spec, sectionId, content, extra);
    // Typing in one section is one undo step; a media pick is a step of its own.
    if (result.ok) {
      // Styled words move with the text, or go when the text under them changes.
      const before = spec.pages
        .flatMap((page) => page.sections)
        .find((candidate) => candidate.id === sectionId);
      let nextSpec = result.spec;
      if (before?.textStyles) {
        const kept = reconcileTextStyles(
          before.content,
          content,
          before.textStyles,
        );
        const fixed = setTextStyles(nextSpec, sectionId, kept);
        if (fixed.ok) nextSpec = fixed.spec;
      }
      setDraft(nextSpec, extra?.addMedia ? undefined : `content:${sectionId}`);
    }
    return result;
  };

  const mediaEnv: MediaEnv = useMemo(
    () => ({
      library: spec.mediaLibrary,
      host: mediaHost,
      newId: (kind) => newMediaId(spec, kind),
      updateItem: (id, patch) => {
        const result = updateMediaItem(spec, id, patch);
        if (result.ok) setDraft(result.spec);
        return result.ok || result.reason === "unchanged";
      },
    }),
    [spec, mediaHost, setDraft],
  );

  // The text, or the words in it, chosen on the preview to be styled (P3.17).
  const [textTarget, setTextTarget] = useState<TextTarget | null>(null);
  const targetSection =
    textTarget && textTarget.sectionId === selection.sectionId
      ? (spec.pages
          .flatMap((candidate) => candidate.sections)
          .find((candidate) => candidate.id === textTarget.sectionId) ?? null)
      : null;
  const targetText = textTarget
    ? stringLeaves(targetSection?.content).find(
        (leaf) => leaf.path.join(".") === textTarget.path,
      )?.value
    : undefined;
  const styleText = (patch: TextRunPatch) => {
    if (!textTarget || !targetSection || targetText === undefined) return;
    const old = targetSection.textStyles ?? {};
    const runs = applyRunPatch(
      old[textTarget.path] ?? [],
      targetText.length,
      textTarget.start,
      textTarget.end,
      patch,
    );
    const styles = { ...old };
    if (runs.length > 0) styles[textTarget.path] = runs;
    else delete styles[textTarget.path];
    const result = setTextStyles(
      spec,
      textTarget.sectionId,
      Object.keys(styles).length > 0 ? styles : undefined,
    );
    if (result.ok) {
      setDraft(result.spec, `textstyle:${textTarget.sectionId}`);
      setAnnouncement(UI.textStyle.changed);
    }
  };

  /** A change to the box of a text (X.17), from the panel or a drag on the preview. */
  const boxText = (sectionId: string, path: string, patch: TextBoxPatch) => {
    const section = spec.pages
      .flatMap((candidate) => candidate.sections)
      .find((candidate) => candidate.id === sectionId);
    if (!section || !mayEditSection(rights, sectionId)) return;
    const old = section.textBoxes ?? {};
    const box = applyBoxPatch(old[path], patch);
    const boxes = { ...old };
    if (box) boxes[path] = box;
    else delete boxes[path];
    const result = setTextBoxes(
      spec,
      sectionId,
      Object.keys(boxes).length > 0 ? boxes : undefined,
    );
    if (result.ok) {
      setDraft(result.spec, `textbox:${sectionId}:${path}`);
      setAnnouncement(UI.textBox.changed);
    }
  };

  const setVisible = (sectionId: string, visible: boolean) => {
    const result = setSectionVisible(spec, sectionId, visible);
    if (!result.ok) return;
    setDraft(result.spec);
    setAnnouncement(
      UI.form.visibleChanged(selectedEntry?.label ?? "Section", visible),
    );
  };

  // A section's own look (P3.16): one undo step per change, like the other edits.
  const setStyle = (sectionId: string, patch: SectionStylePatch) => {
    const result = setSectionStyle(spec, sectionId, patch);
    if (!result.ok) return;
    setDraft(result.spec);
    const label = selectedEntry?.label ?? "Section";
    const stillStyled = result.spec.pages
      .flatMap((page) => page.sections)
      .find((section) => section.id === sectionId)?.style;
    setAnnouncement(
      stillStyled
        ? UI.sectionStyle.changed(label)
        : UI.sectionStyle.resetDone(label),
    );
  };

  const touched = canUndo(history) || canRedo(history);
  const dirty = useMemo(() => !sameContent(spec, saved), [spec, saved]);

  // A newer version by someone else (P4.10): what changed and whether the
  // person's unsaved changes combine with it.
  const newerView = useMemo<NewerView | null>(() => {
    if (newer === null) return null;
    if (theirs.kind !== "ready") return { kind: theirs.kind };
    return {
      kind: "ready",
      changes: describeDiff(diffSpecs(saved, theirs.spec), saved, theirs.spec),
      merge: dirty ? mergeSpecs(saved, theirs.spec, spec) : null,
    };
  }, [newer, theirs, saved, spec, dirty]);

  // Drafts: found once when the editor opens, kept after a pause in editing.
  const drafts = saveHost?.drafts ?? null;
  const siteId = saveHost?.siteId ?? null;
  // The stored draft is read from the browser's storage as an external store
  // (nothing on the server), so the first render matches the server's.
  const storedDraft = useSyncExternalStore(
    subscribeToNothing,
    () => (drafts && siteId !== null ? readDraftText(drafts, siteId) : null),
    () => null,
  );
  const found = useMemo<Draft | null>(() => {
    // Once this editor has kept a draft itself, what is in storage is its own: never offered back.
    if (answered || kept !== null || siteId === null) return null;
    const read = parseDraft(storedDraft, siteId);
    // A draft that says what the saved version says is nothing to restore.
    return read.kind === "found" && !sameContent(read.draft.spec, saved)
      ? read.draft
      : null;
  }, [answered, kept, siteId, storedDraft, saved]);

  useEffect(() => {
    // While a found draft waits for an answer, nothing is written over it.
    if (!drafts || siteId === null || version === null || found) return;
    if (!dirty) {
      // Back to the saved spec (an undo, or a save): the draft is no longer needed.
      // Never before the first edit: the first render after a reload has not
      // looked at a draft that is waiting there (it hydrates from the server's
      // snapshot, which has none).
      if (touched) clearDraft(drafts, siteId);
      return;
    }
    const timer = setTimeout(() => {
      const ok = writeDraft(drafts, { siteId, baseVersion: version, spec });
      setKept({ spec, ok });
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [drafts, siteId, version, found, dirty, touched, spec]);

  const [leaveProblem, setLeaveProblem] = useState<LeaveProblem>(null);
  /** Writes the draft now (before leaving), not after the autosave pause. */
  const keepDraftNow = () => {
    if (!drafts || siteId === null || version === null) return false;
    const ok = writeDraft(drafts, { siteId, baseVersion: version, spec });
    if (ok) setKept({ spec, ok });
    return ok;
  };

  const draftNote: DraftNote =
    dirty && kept?.spec === spec ? (kept.ok ? "kept" : "not-kept") : "none";

  const status: SaveStatus = saving
    ? { kind: "saving" }
    : result && result.at === spec
      ? result.status
      : newer !== null && dismissed === newer
        ? { kind: "behind", newer, version }
        : dirty
          ? saveHost
            ? { kind: "unsaved" }
            : { kind: "unsaved-here" }
          : { kind: "clean", version };

  // The save form may have unmounted in this commit. Only recover focus when
  // its former control was removed and the person has not focused elsewhere.
  useEffect(() => {
    const previous = focusAfterSave.current;
    if (!previous) return;
    focusAfterSave.current = null;
    if (!previous.isConnected && document.activeElement === document.body) {
      undoRef.current?.focus();
    }
  });

  const undoStep = () => {
    if (!canUndo(history)) {
      setAnnouncement(UI.save.nothingToUndo);
      return;
    }
    const next = undo(history);
    setHistory(next);
    setAnnouncement(UI.save.undone(next.past.length));
  };

  const redoStep = () => {
    if (!canRedo(history)) {
      setAnnouncement(UI.save.nothingToRedo);
      return;
    }
    const next = redo(history);
    setHistory(next);
    setAnnouncement(UI.save.redone(next.future.length));
  };

  /** Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Y), except in a field, where the browser's own undo stays. */
  const onShortcut = (event: KeyboardEvent<HTMLElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey) {
      event.preventDefault();
      undoStep();
    } else if ((key === "z" && event.shiftKey) || key === "y") {
      event.preventDefault();
      redoStep();
    }
  };

  // Publish and unpublish (P11.1): a pointer to a saved version, not a
  // version. The server holds the same rights and the same gate. Editing a
  // newer version never changes what is live.
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishMessage, setPublishMessage] = useState<{
    kind: "ok" | "problem";
    text: string;
  } | null>(null);
  const [liveVersion, setLiveVersion] = useState<number | null>(
    saveHost?.publishedVersion ?? null,
  );
  const [reviewFacts, setReviewFacts] = useState<{
    version: number;
    approvedVersion: number | null;
    changesRequested: boolean;
  } | null>(null);
  const askReview = saveHost?.review;
  useEffect(() => {
    if (!askReview || version === null) return;
    let live = true;
    void askReview({ version })
      .then((found) => {
        if (live && found.ok) setReviewFacts({ version, ...found });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [askReview, version]);
  const publishFindingsList = useMemo(() => {
    const found = publishFindings(saved);
    const review =
      reviewFacts && reviewFacts.version === version && version !== null
        ? reviewFinding({
            version,
            approvedVersion: reviewFacts.approvedVersion,
            changesRequested: reviewFacts.changesRequested,
          })
        : null;
    return review ? [...found, review] : found;
  }, [saved, reviewFacts, version]);
  const movePointer = async (to: "publish" | "unpublish") => {
    const P = UI.publish;
    const call =
      to === "publish"
        ? version === null
          ? undefined
          : () => saveHost?.publish?.({ version })
        : () => saveHost?.unpublish?.();
    if (!call || publishBusy || (to === "publish" && dirty)) return;
    setPublishBusy(true);
    setPublishMessage(null);
    const outcome = await Promise.resolve(call()).catch(
      (): { ok: false; reason: "failed" } => ({ ok: false, reason: "failed" }),
    );
    setPublishBusy(false);
    if (outcome?.ok) {
      // The panel's live line is the result; only a problem gets a message.
      setLiveVersion(outcome.publishedVersion);
      return;
    }
    const text =
      outcome?.reason === "not-allowed" ? P.refused(outcome.denied) : P.failed;
    setPublishMessage({ kind: "problem", text });
  };

  const saveVersion = async () => {
    if (!saveHost || version === null || saving) return;
    if (!dirty) {
      setAnnouncement(UI.save.nothingToSave);
      return;
    }
    const text = summary.trim();
    if (!text) {
      setSummaryProblem(UI.save.summaryRequired);
      summaryRef.current?.focus();
      return;
    }
    const snapshot = spec;
    setSummaryProblem(null);
    setSaving(true);
    const outcome = await saveHost
      .save({ spec: snapshot, baseVersion: version, summary: text })
      .catch((): { ok: false; reason: "failed" } => ({
        ok: false,
        reason: "failed",
      }));
    setSaving(false);
    if (outcome.ok) {
      const focused = document.activeElement;
      if (
        focused instanceof HTMLElement &&
        summaryRef.current?.form?.contains(focused)
      ) {
        focusAfterSave.current = focused;
      }
      setSaved(snapshot);
      setVersion(outcome.version);
      setSummary("");
      setResult({
        at: snapshot,
        status: { kind: "saved", version: outcome.version },
      });
      return;
    }
    const failure: SaveStatus =
      outcome.reason === "conflict"
        ? { kind: "conflict", currentVersion: outcome.currentVersion }
        : outcome.reason === "signed-out"
          ? { kind: "signed-out" }
          : outcome.reason === "invalid"
            ? { kind: "invalid" }
            : outcome.reason === "not-allowed"
              ? { kind: "not-allowed", denied: outcome.denied }
              : { kind: "failed" };
    setResult({ at: snapshot, status: failure });
    if (outcome.reason === "conflict") {
      // Show the choices again, and learn what the newer version is.
      setDismissed(null);
      if (outcome.currentVersion !== null) seenNewer(outcome.currentVersion);
      else void checkNewer();
    }
  };

  /**
   * Restores an old version from the history panel (P4.8): the host writes it
   * as a NEW version on top of the one this editor is on, and the editor then
   * adopts that new version as its baseline (spec, version, saved state).
   * With unsaved changes the undo history is kept and the restored version is
   * one more step on it, so "Undo Last Change" brings the unsaved work back;
   * with none, the history starts again from the restored version. A draft
   * is never a version, so nothing unsaved is written by a restore.
   */
  const restoreFromHistory = async (target: number): Promise<RestoreResult> => {
    const H = UI.history;
    const host = saveHost?.history;
    if (!host || version === null)
      return { ok: false, message: H.restoreFailed };
    const outcome = await host
      .restore({ version: target, baseVersion: version })
      .catch(() => null);
    if (!outcome) return { ok: false, message: H.restoreFailed };
    if (!outcome.ok) {
      if (outcome.reason === "conflict") {
        setDismissed(null);
        if (outcome.currentVersion !== null) seenNewer(outcome.currentVersion);
      }
      const message =
        outcome.reason === "conflict"
          ? H.restoreConflict(outcome.currentVersion)
          : outcome.reason === "signed-out"
            ? H.restoreSignedOut
            : outcome.reason === "not-found"
              ? H.restoreNotFound
              : outcome.reason === "not-allowed"
                ? H.restoreNotAllowed
                : H.restoreFailed;
      return { ok: false, message };
    }
    const keepWork = dirty;
    setHistory((current) =>
      keepWork
        ? commit(breakRun(current), outcome.spec)
        : createHistory(outcome.spec),
    );
    setSaved(outcome.spec);
    setVersion(outcome.version);
    setSummary("");
    setSummaryProblem(null);
    setResult(null);
    // `kept` stays as it is: it is what tells this editor's own autosaved draft
    // from a draft found on reload, so resetting it would offer the editor its
    // own draft back. The effect above clears the draft now that it is clean.
    return { ok: true, version: outcome.version, kept: keepWork };
  };

  /** Keep editing past the newer version: the status line keeps saying it exists. */
  const keepEditing = () => {
    if (newer === null) return;
    setDismissed(newer);
    setFocusUndo((n) => n + 1);
  };

  /** Adopts the newer version as the baseline, with this person's changes as a draft when they have any. */
  const loadNewer = () => {
    if (newer === null || theirs.kind !== "ready" || version === null) return;
    if (dirty) {
      const kept =
        drafts !== null &&
        siteId !== null &&
        !found &&
        writeDraft(drafts, { siteId, baseVersion: version, spec });
      if (!kept) {
        setAnnouncement(UI.newer.notLoaded);
        return;
      }
    }
    setHistory(createHistory(theirs.spec));
    setSaved(theirs.spec);
    setVersion(newer);
    setSummary("");
    setSummaryProblem(null);
    setResult(null);
    setKept(null);
    // The kept draft is found like one left by a reload: from an older version, so it offers a merge.
    setAnswered(false);
    setCombineNote(null);
    setAnnouncement(UI.newer.loaded(newer, dirty));
    setFocusUndo((n) => n + 1);
  };

  /** The person's changes on top of the newer version: one more step, so Undo brings the old state back. */
  const combineNewer = () => {
    if (newer === null || theirs.kind !== "ready") return;
    const merge = newerView?.kind === "ready" ? newerView.merge : null;
    if (!merge) return;
    if (!merge.ok) {
      setAnnouncement(
        merge.reason === "clash"
          ? UI.newer.notCombined(merge.clashes.length)
          : UI.newer.notCombinedInvalid,
      );
      return;
    }
    setHistory((current) => commit(breakRun(current), merge.spec));
    setSaved(theirs.spec);
    setVersion(newer);
    setResult(null);
    setAnnouncement(UI.newer.combined(newer));
    setFocusUndo((n) => n + 1);
  };

  /** A draft from an older version: its starting version is read, then three-way merged with what is here now. */
  const combineDraft = async () => {
    const history = saveHost?.history;
    if (!found || !history || combiningDraft) return;
    const draft = found;
    const D = UI.save.draftFound;
    setCombiningDraft(true);
    setCombineNote(null);
    const start = await history
      .compare({ version: draft.baseVersion })
      .catch(() => null);
    setCombiningDraft(false);
    if (!start?.ok) {
      setCombineNote({ text: D.combineFailed, lines: [] });
      return;
    }
    const merge = mergeSpecs(start.spec, spec, draft.spec);
    if (!merge.ok) {
      setCombineNote(
        merge.reason === "clash"
          ? {
              text: D.combineBlocked(merge.clashes.length),
              lines: merge.clashes.map((clash) => clash.text),
            }
          : { text: D.combineInvalid, lines: [] },
      );
      return;
    }
    setDraft(merge.spec);
    if (drafts && siteId !== null) clearDraft(drafts, siteId);
    setAnswered(true);
    setCombineNote(null);
    setAnnouncement(D.combined(version ?? draft.baseVersion));
    setFocusUndo((n) => n + 1);
  };

  const restoreDraft = () => {
    if (!found) return;
    // One step on the history, so restoring can be undone.
    setDraft(found.spec);
    setAnswered(true);
    setAnnouncement(UI.save.draftFound.restored);
    undoRef.current?.focus();
  };

  const discardDraft = () => {
    if (drafts && siteId !== null) clearDraft(drafts, siteId);
    setAnswered(true);
    setAnnouncement(UI.save.draftFound.discarded);
    undoRef.current?.focus();
  };

  if (!page) {
    return (
      <main className={styles.shell}>
        <h1 className={styles.title}>{UI.title(spec.meta.name)}</h1>
        <p className={HELP}>{UI.noPages}</p>
      </main>
    );
  }

  // The open post's page is in the preview while the blog's list is selected (P8.5b).
  const previewPost =
    selectedSection?.type === "blogPost"
      ? (spec.blog.posts.find((post) => post.id === openPostId) ?? null)
      : null;

  // The selected section is open for editing only if this person may change it (P5.7).
  const setHeader = (patch: HeaderStylePatch) => {
    const result = setHeaderStyle(spec, patch);
    // A colour dragged in the picker is one undo step.
    if (result.ok) setDraft(result.spec, `header:${Object.keys(patch)}`);
  };
  const headerStylePanel = (
    // The Design panel below says why; one note is enough.
    <Gate open={rights.design}>
      <HeaderStylePanel
        spec={spec}
        onStyle={setHeader}
        openKey={headerPick}
        rootRef={headerPanel}
        extra={
          <Gate open={rights.siteWide}>
            <StickyHeaderToggle
              spec={spec}
              onSpec={setDraft}
              announce={setAnnouncement}
            />
          </Gate>
        }
      />
    </Gate>
  );

  // The comments strip: the open ones, in the order of their numbers. A client
  // never sees it.
  const openComments =
    comments && rights.readOnly !== "client"
      ? comments.threads
          .filter((t) => t.resolvedAt === null && !resolvedHere.has(t.id))
          .sort(
            (a, b) =>
              (commentNumbers.get(a.id) ?? 0) - (commentNumbers.get(b.id) ?? 0),
          )
      : [];
  const activeThread = openComments.find((t) => t.id === activeComment) ?? null;
  const sectionOpen =
    selectedSection === null || mayEditSection(rights, selectedSection.id);
  const sectionReason = rights.readOnly ? undefined : UI.rights.section;

  return (
    <main className={styles.shell} onKeyDown={onShortcut}>
      <a className={styles.skip} href={`#${previewId}`}>
        {UI.skipToPreview}
      </a>
      <h1 className={styles.title}>{UI.title(spec.meta.name)}</h1>

      {siteLinks ? (
        <SiteLinks
          host={siteLinks}
          unsaved={dirty}
          keepDraft={keepDraftNow}
          problem={leaveProblem}
          onProblem={setLeaveProblem}
          className={styles.siteLinks}
        />
      ) : null}

      {found ? (
        <DraftPrompt
          className={styles.span}
          usable={version !== null && draftIsCurrent(found, version)}
          when={new Date(found.keptAt).toLocaleString("en")}
          base={found.baseVersion}
          current={version ?? found.baseVersion}
          onRestore={restoreDraft}
          onDiscard={discardDraft}
          onCombine={saveHost?.history ? () => void combineDraft() : undefined}
          combining={combiningDraft}
          combineNote={combineNote}
        />
      ) : null}

      {newer !== null &&
      newerView !== null &&
      dismissed !== newer &&
      version !== null ? (
        <NewerVersionNotice
          className={styles.span}
          version={version}
          newer={newer}
          view={newerView}
          unsaved={dirty}
          canKeepAsDraft={drafts !== null && siteId !== null && !found}
          onKeep={keepEditing}
          onLoad={loadNewer}
          onCombine={combineNewer}
        />
      ) : null}

      {rights.readOnly ? (
        <GateNote>
          {rights.readOnly === "client"
            ? UI.rights.readOnlyClient
            : UI.rights.readOnlyUnassigned}
        </GateNote>
      ) : null}

      <span
        aria-live="polite"
        aria-atomic="true"
        className={styles.visuallyHidden}
      >
        {statusText(status)}
      </span>

      {dirty ||
      saving ||
      (version !== null && version > 1) ||
      status.kind === "saved" ||
      status.kind === "behind" ? (
        <div className={styles.saveArea}>
          {saveHost?.history && version !== null && version > 1 ? (
            <VersionHistoryPanel
              host={saveHost.history}
              currentVersion={version}
              hasUnsaved={dirty}
              onRestore={restoreFromHistory}
              announce={setAnnouncement}
              canRestore={rights.restore}
              showCleanStatus={status.kind === "clean"}
            />
          ) : null}
          {status.kind !== "clean" ||
          !saveHost?.history ||
          version === null ||
          version <= 1 ? (
            <SavePanel
              showForm={dirty || saving}
              status={status}
              draftNote={draftNote}
              canSave={saveHost !== null && dirty && !rights.readOnly}
              summary={summary}
              onSummary={(value) => {
                setSummary(value);
                setSummaryProblem(null);
              }}
              summaryProblem={summaryProblem}
              onSave={() => void saveVersion()}
              summaryRef={summaryRef}
            />
          ) : null}
        </div>
      ) : null}

      {openComments.length > 0 && comments ? (
        <CommentsStrip
          className={styles.commentsStrip}
          threads={openComments}
          numbers={commentNumbers}
          activeId={activeComment}
          onPick={pickComment}
        />
      ) : null}

      <div className={styles.sidebar}>
        {saveHost !== null && version !== null && !rights.readOnly ? (
          <PublishPanel
            liveVersion={liveVersion}
            editingVersion={version}
            findings={publishFindingsList}
            canPublish={rights.publish}
            unsaved={dirty}
            busy={publishBusy}
            message={publishMessage}
            onPublish={() => void movePointer("publish")}
            onUnpublish={() => void movePointer("unpublish")}
          />
        ) : null}
        {saveHost?.domains && version !== null && !rights.readOnly ? (
          <DomainsPanel host={saveHost.domains} canManage={rights.publish} />
        ) : null}
        <Gate open={rights.siteWide}>
          <OnePageToggle
            spec={spec}
            onSpec={setDraft}
            announce={setAnnouncement}
          />
        </Gate>

        <Gate
          open={rights.siteWide}
          reason={rights.readOnly ? undefined : UI.rights.siteWide}
        >
          <LogoPanel
            spec={spec}
            onSpec={setDraft}
            announce={setAnnouncement}
            media={mediaEnv}
          />
        </Gate>

        <FoldPanel as="nav" headingId={pagesId} heading={UI.pagesHeading}>
          <PageList
            pages={pages}
            selectedPageId={selection.pageId}
            onSelect={openPage}
          />
          {/* The reason is given once, in the panels below. */}
          <Gate open={rights.siteWide}>
            <AddPagePanel
              spec={spec}
              onAdd={(added) => {
                setDraft(added.spec);
                setChosen({ pageId: added.pageId, sectionId: null });
                setAnnouncement(UI.addPage.added(added.title));
              }}
            />
          </Gate>
        </FoldPanel>

        <FoldPanel
          headingId={sectionsId}
          heading={UI.sectionsHeading(page.title)}
        >
          <SectionList
            sections={sections}
            selectedSectionId={selection.sectionId}
            onSelect={openSection}
            canMove={(id, step) => canMoveBy(spec, page.id, id, step)}
            onMove={moveBy}
            onDrop={dropOn}
            canReorder={rights.addReorder}
          />
          {/* The section panel below says why; one note is enough. */}
          <Gate open={sectionOpen}>
            <VariantPicker
              section={selectedEntry}
              variant={selectedVariant}
              onChange={setVariant}
            />
          </Gate>
          <Gate
            open={rights.addReorder}
            reason={rights.readOnly ? undefined : UI.rights.addReorder}
          >
            <SectionLibrary
              canAdd={(type) => canAdd(spec, page.id, type)}
              onAdd={add}
            />
          </Gate>
        </FoldPanel>
      </div>

      <section aria-labelledby={previewId} className={styles.preview}>
        {/* tabIndex -1: the skip link moves focus here, in every browser. */}
        <h2 id={previewId} tabIndex={-1} className={styles.heading}>
          {UI.previewHeading}
        </h2>
        <p className={HELP}>{UI.previewHelp}</p>
        {/* Stays in view below the account bar while the page scrolls. */}
        <div className={styles.previewTools}>
          <DevicePicker
            device={device}
            onChange={(next) => {
              setDevice(next);
              setAnnouncement(
                UI.device.chosen(UI.device[next], deviceWidth(next)),
              );
            }}
          />
          <UndoRedo
            canUndo={canUndo(history)}
            canRedo={canRedo(history)}
            onUndo={undoStep}
            onRedo={redoStep}
            undoRef={undoRef}
          />
          {hasDarkTheme ? (
            <Button
              type="button"
              variant="outline"
              className={TOGGLE}
              aria-pressed={previewDark}
              onClick={() => {
                setPreviewDark(!previewDark);
                setAnnouncement(UI.previewTheme.shown(!previewDark));
              }}
            >
              {UI.previewTheme.toggle}
            </Button>
          ) : null}
        </div>
        <PreviewPane
          spec={spec}
          slug={spec.meta.layout === "single" ? "" : page.slug}
          pageTitle={previewPost ? previewPost.title : page.title}
          postId={previewPost?.id ?? null}
          theme={hasDarkTheme ? (previewDark ? "dark" : "light") : undefined}
          sectionCss={sectionCss}
          selectedSectionId={
            headerPick > 0 ? HEADER_SELECTION : selection.sectionId
          }
          quote={
            activeThread?.quote && activeThread.sectionId
              ? {
                  sectionId:
                    activeThread.sectionId === SITE_HEADER_ID
                      ? HEADER_SELECTION
                      : activeThread.sectionId,
                  text: activeThread.quote,
                }
              : null
          }
          commentBox={
            activeThread && comments
              ? {
                  sectionId:
                    activeThread.sectionId === SITE_HEADER_ID
                      ? HEADER_SELECTION
                      : activeThread.sectionId &&
                          sectionExists(activeThread.sectionId)
                        ? activeThread.sectionId
                        : null,
                  text: activeThread.quote,
                  content: (
                    <CommentCard
                      key={activeThread.id}
                      thread={activeThread}
                      number={commentNumbers.get(activeThread.id) ?? 0}
                      companyId={comments.companyId}
                      actions={comments.actions}
                      sectionGone={
                        activeThread.sectionId !== null &&
                        activeThread.sectionId !== SITE_HEADER_ID &&
                        !sectionExists(activeThread.sectionId)
                      }
                      sentReplies={sentReplies[activeThread.id] ?? []}
                      onReplied={(body) =>
                        setSentReplies((all) => ({
                          ...all,
                          [activeThread.id]: [
                            ...(all[activeThread.id] ?? []),
                            body,
                          ],
                        }))
                      }
                      onResolved={(id) => {
                        setResolvedHere((all) => new Set(all).add(id));
                        setActiveComment(null);
                        setAnnouncement(UI.comments.resolved);
                      }}
                      onClose={() => setActiveComment(null)}
                    />
                  ),
                }
              : null
          }
          onSelectHeader={() => {
            setHeaderPick((count) => count + 1);
            setAnnouncement(UI.headerStyle.selected);
          }}
          // A click inside a section selects it, like choosing it in the list.
          onSelectSection={openSection}
          // Typing on the preview: the same edit as typing in the panel.
          onTextTarget={setTextTarget}
          onBoxText={sectionOpen ? boxText : undefined}
          onEditText={
            sectionOpen
              ? (sectionId, path, value) => {
                  const section = spec.pages
                    .flatMap((candidate) => candidate.sections)
                    .find((candidate) => candidate.id === sectionId);
                  if (!section || !mayEditSection(rights, sectionId))
                    return false;
                  const result = editContent(
                    sectionId,
                    setAtPath(section.content, path, value),
                  );
                  return result.ok;
                }
              : undefined
          }
          device={device}
          onOpenPage={(slug) => {
            setOpenPostId(null);
            const target = spec.pages.find(
              (candidate) => candidate.slug === slug,
            );
            if (target) openPage(target.id);
          }}
        />
      </section>

      <aside aria-label={UI.editPanels} className={styles.panels} tabIndex={0}>
        {/* Chosen in the preview, the header's panel comes to the top. */}
        {headerPick > 0 ? headerStylePanel : null}
        {targetSection && textTarget && targetText !== undefined ? (
          <Gate open={sectionOpen} reason={sectionReason}>
            <TextStylePanel
              target={textTarget}
              runs={targetSection.textStyles?.[textTarget.path] ?? []}
              textLength={targetText.length}
              siteColors={spec.design.tokens.colors}
              sectionStyle={targetSection.style}
              onPatch={styleText}
            />
            <TextBoxPanel
              box={targetSection.textBoxes?.[textTarget.path]}
              onPatch={(patch) =>
                boxText(textTarget.sectionId, textTarget.path, patch)
              }
            />
          </Gate>
        ) : null}

        <Gate open={sectionOpen} reason={sectionReason}>
          <SectionPanel
            section={selectedSection}
            entry={selectedEntry}
            context={formContext}
            onContent={editContent}
            media={mediaEnv}
            onVisible={setVisible}
            siteColors={spec.design.tokens.colors}
            onStyle={setStyle}
            announce={setAnnouncement}
            canRemoveBlocks={rights.delete}
          />
        </Gate>

        {selectedSection?.type === "gallery" ? (
          <Gate
            open={rights.siteWide}
            reason={rights.readOnly ? undefined : UI.rights.siteWide}
          >
            <GalleryPanel
              spec={spec}
              galleryId={selectedSection.content.galleryId}
              canRemove={rights.delete}
              media={mediaEnv}
              onSpec={setDraft}
              announce={setAnnouncement}
            />
          </Gate>
        ) : null}

        {selectedSection?.type === "blogPost" ? (
          <Gate
            open={rights.siteWide}
            reason={rights.readOnly ? undefined : UI.rights.siteWide}
          >
            <BlogPanel
              spec={spec}
              openId={openPostId}
              onOpen={setOpenPostId}
              canRemove={rights.delete}
              media={mediaEnv}
              onSpec={setDraft}
              announce={setAnnouncement}
            />
          </Gate>
        ) : null}

        {headerPick > 0 ? null : headerStylePanel}

        <Gate
          open={rights.design}
          reason={rights.readOnly ? undefined : UI.rights.design}
        >
          <TemplatePanel
            spec={spec}
            onSpec={setDraft}
            announce={setAnnouncement}
          />
          <DesignMdPanel
            spec={spec}
            onSpec={setDraft}
            announce={setAnnouncement}
          />
          {fontUpload && (
            <FontUploadPanel
              spec={spec}
              upload={fontUpload}
              onSpec={setDraft}
              announce={setAnnouncement}
            />
          )}
          <TokenPanel
            spec={spec}
            onSpec={setDraft}
            announce={setAnnouncement}
          />
        </Gate>

        <Gate
          open={rights.siteWide}
          reason={rights.readOnly ? undefined : UI.rights.siteWide}
        >
          <NavigationPanel
            spec={spec}
            onSpec={setDraft}
            announce={setAnnouncement}
            canRemove={rights.delete}
          />
        </Gate>

        <Gate
          open={rights.siteWide}
          reason={rights.readOnly ? undefined : UI.rights.siteWide}
        >
          <SeoPanel
            spec={spec}
            pageId={page.id}
            onSpec={setDraft}
            announce={setAnnouncement}
            media={mediaEnv}
          />
        </Gate>
      </aside>

      <p role="status" className={styles.visuallyHidden}>
        {announcement}
      </p>
    </main>
  );
}
