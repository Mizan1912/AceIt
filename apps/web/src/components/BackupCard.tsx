import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { api } from "../lib/api";
import { isApp, mediaUrl } from "../lib/server";
import { Card, ErrorNote, btnSecondary } from "./ui";

/** Download everything you made as one file, or load such a file back. */
export function BackupCard() {
  const qc = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const restore = useMutation({
    mutationFn: async (f: File) => {
      let data: unknown;
      try {
        data = JSON.parse(await f.text());
      } catch {
        throw new Error("That file is not a StudyOS backup (it is not JSON).");
      }
      return api.restoreBackup(data);
    },
    onSuccess: () => qc.invalidateQueries(),
    onSettled: () => {
      if (file.current) file.current.value = "";
    },
  });
  return (
    <Card className="mt-4">
      <h2 className="font-semibold">Your data</h2>
      <p className="mt-1 text-sm text-muted">
        One file with your profile, practice and mock answers, mistakes, focus time and PDFs. Keep a
        copy somewhere safe, or move to another computer.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <a
          href={mediaUrl("/api/backup")}
          // In the Android app the phone's browser saves the file.
          {...(isApp() ? { target: "_blank", rel: "noreferrer" } : { download: true })}
          className={`${btnSecondary} min-h-11`}
        >
          Download a backup
        </a>
        <label htmlFor="restore-file" className={`${btnSecondary} min-h-11 cursor-pointer`}>
          Restore from a backup…
        </label>
        <input
          id="restore-file"
          ref={file}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (
              confirm(
                `Replace everything in StudyOS with "${f.name}"? Your current answers, mistakes and focus time are replaced by the backup's. Download a backup first if you may want them.`,
              )
            )
              restore.mutate(f);
            else e.target.value = "";
          }}
        />
      </div>
      {restore.isPending && <p className="mt-2 text-sm text-muted">Restoring…</p>}
      {restore.error && <ErrorNote error={restore.error} />}
      {restore.data && (
        <p className="mt-2 text-sm text-ok" role="status">
          Restored: {restore.data.counts.answer_attempts ?? 0} answers,{" "}
          {restore.data.counts.student_mistakes ?? 0} mistakes,{" "}
          {restore.data.counts.test_attempts ?? 0} tests.
        </p>
      )}
    </Card>
  );
}
