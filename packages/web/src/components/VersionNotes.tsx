import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { patchVersionNotes } from "../api/client.ts";
import type { VersionDetail } from "../api/types.ts";
import { STR } from "../lib/strings.ts";
import { errorText } from "../i18n/index.ts";
import { Button } from "./Button.tsx";

export const NOTES_MIN = 10;
export const NOTES_MAX = 2000;

/** Visible notes: pending keeps any fallback text hidden until the model finishes. */
export function visibleVersionNotes(
  v: Pick<VersionDetail, "changelog" | "changelog_source">,
): string | null {
  if (v.changelog_source === "pending") return null;
  return v.changelog?.trim() ? v.changelog : null;
}

/** Source mark: model / auto / pending / none. Author has notes and no extra mark. */
export function notesSourceLabel(
  source: VersionDetail["changelog_source"],
  model: string | null | undefined,
): string {
  if (source === "model") {
    const name = model?.trim() ?? "";
    return STR.art.versions.sourceModel(name);
  }
  if (source === "auto") return STR.art.versions.sourceAuto;
  if (source === "pending") return STR.art.versions.sourcePending;
  if (source === "author") return "";
  return STR.art.versions.sourceNone;
}

export function VersionNotesBlock({
  type,
  name,
  version,
  canEdit,
}: {
  type: string;
  name: string;
  version: VersionDetail;
  canEdit: boolean;
}) {
  const text = visibleVersionNotes(version);
  const mark = notesSourceLabel(version.changelog_source, version.changelog_model);
  return (
    <div className="space-y-1">
      {text ? (
        <p
          data-testid="version-notes"
          className="whitespace-pre-wrap text-sm text-ink-2"
          translate="no"
        >
          {text}
        </p>
      ) : null}
      {mark ? (
        <p data-testid="version-notes-source" className="text-xs text-muted">
          {mark}
        </p>
      ) : null}
      {canEdit ? <VersionNotesEditor type={type} name={name} version={version} /> : null}
    </div>
  );
}

function VersionNotesEditor({
  type,
  name,
  version,
}: {
  type: string;
  name: string;
  version: VersionDetail;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [focusEdit, setFocusEdit] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const queryClient = useQueryClient();
  const initial = visibleVersionNotes(version) ?? "";
  const ver = version.version;
  const countId = "version-notes-count-" + ver;
  const errorId = "version-notes-error-" + ver;

  const mut = useMutation({
    mutationFn: (changelog: string) => patchVersionNotes(type, name, version.version, changelog),
    onSuccess: async () => {
      setOpen(false);
      setError(null);
      setFocusEdit(true);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["versions", type, name] }),
        queryClient.invalidateQueries({ queryKey: ["version", type, name] }),
        queryClient.invalidateQueries({ queryKey: ["artifact", type, name] }),
        queryClient.invalidateQueries({ queryKey: ["audit", type, name] }),
      ]);
    },
    onError: (err: unknown) => {
      setError(errorText(err));
    },
  });

  useEffect(() => {
    if (open) textRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open && focusEdit) {
      editRef.current?.focus();
      setFocusEdit(false);
    }
  }, [open, focusEdit]);

  function openEditor() {
    setDraft(initial);
    setError(null);
    setOpen(true);
  }

  function cancel() {
    setOpen(false);
    setError(null);
    setDraft(initial);
    setFocusEdit(true);
  }

  function save() {
    const text = draft.trim();
    if (text.length < NOTES_MIN || text.length > NOTES_MAX) {
      setError(STR.art.versions.notesInvalid);
      queueMicrotask(() => textRef.current?.focus());
      return;
    }
    setError(null);
    mut.mutate(text);
  }

  if (!open) {
    return (
      <button
        ref={editRef}
        type="button"
        data-testid="version-notes-edit"
        aria-label={STR.art.versions.editNotesOf(ver)}
        className="rounded-sf border border-line px-2 py-1 text-xs text-ink-2 hover:border-accent"
        onClick={openEditor}
      >
        {STR.art.versions.editNotes}
      </button>
    );
  }

  const count = draft.length;
  const describedBy = error ? countId + " " + errorId : countId;
  return (
    <div className="space-y-2 rounded-sf border border-line bg-surface-2 p-2">
      <textarea
        ref={textRef}
        data-testid="version-notes-input"
        className="w-full rounded-sf border border-line bg-bg px-2 py-1.5 text-sm text-ink"
        rows={4}
        maxLength={NOTES_MAX}
        value={draft}
        aria-label={STR.art.versions.notesOf(ver)}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError(null);
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={countId} data-testid="version-notes-count" className="text-xs text-muted">
          {STR.art.versions.notesCount(count)}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            data-testid="version-notes-cancel"
            className="rounded-sf border border-line px-3 py-1.5 text-sm"
            onClick={cancel}
          >
            {STR.art.common.cancel}
          </button>
          <Button
            type="button"
            data-testid="version-notes-save"
            className="rounded-sf bg-accent px-3 py-1.5 text-sm font-medium text-on-accent"
            pending={mut.isPending}
            onClick={save}
          >
            {STR.art.versions.saveNotes}
          </Button>
        </div>
      </div>
      {error ? (
        <p
          id={errorId}
          data-testid="version-notes-error"
          role="alert"
          className="text-sm text-danger"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
