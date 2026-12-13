import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type CustomBackgroundDto } from "../lib/api";
import { Card, ErrorNote, btnPrimary, btnSecondary } from "./ui";

const SCENES: { id: string; label: string }[] = [
  { id: "all", label: "Every screen" },
  { id: "garden", label: "Today" },
  { id: "deck", label: "Practice and syllabus" },
  { id: "arena", label: "Tests and boss battles" },
  { id: "lair", label: "Mistakes" },
  { id: "stars", label: "Progress and skills" },
  { id: "archive", label: "Papers and library" },
  { id: "harbor", label: "Everything else" },
];

/**
 * Setup → My backgrounds: your own pictures or short looping videos behind the
 * app. They stay on the machine running StudyOS; nothing is uploaded elsewhere.
 */
export function BackgroundsCard() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["backgrounds"], queryFn: api.customBackgrounds });
  const [scene, setScene] = useState("all");
  const add = useMutation({
    mutationFn: (f: File) =>
      api.addCustomBackground(f.name.replace(/\.\w+$/, "").slice(0, 40) || "Background", scene, f),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["backgrounds"] }),
  });
  return (
    <Card className="mt-4" id="backgrounds">
      <h2 className="font-semibold">My backgrounds</h2>
      <p className="mt-1 text-sm text-muted">
        Put your own picture (PNG, JPEG, WebP up to 12 MB) or a short looping video (WebM or MP4 up
        to 40 MB) behind the app. It moves slowly, with light and embers, when effects are Full.
        Kept only on this computer.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm">
          <span className="block font-medium">Show it on</span>
          <select
            value={scene}
            onChange={(e) => setScene(e.target.value)}
            className="mt-1 min-h-11 rounded-md border border-line bg-surface px-2"
          >
            {SCENES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className={`${btnPrimary} min-h-11 cursor-pointer`}>
          {add.isPending ? "Adding…" : "Add picture or video"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,video/webm,video/mp4"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) add.mutate(f);
            }}
          />
        </label>
      </div>
      {add.error && <ErrorNote error={add.error} />}
      {list.data && list.data.backgrounds.length > 0 && (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {list.data.backgrounds.map((b) => (
            <BackgroundRow key={b.id} b={b} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function BackgroundRow({ b }: { b: CustomBackgroundDto }) {
  const qc = useQueryClient();
  const [focusY, setFocusY] = useState(b.focusY);
  const [dim, setDim] = useState(b.dim);
  const save = useMutation({
    mutationFn: (p: Parameters<typeof api.updateCustomBackground>[1]) =>
      api.updateCustomBackground(b.id, p),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["backgrounds"] }),
  });
  const del = useMutation({
    mutationFn: () => api.deleteCustomBackground(b.id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["backgrounds"] }),
  });
  const style = { objectPosition: `50% ${focusY}%` };
  return (
    <li className="rounded-md border border-line p-2">
      <div className="relative h-28 overflow-hidden rounded">
        {b.kind === "video" ? (
          <video
            src={b.url}
            muted
            loop
            playsInline
            autoPlay
            className="h-full w-full object-cover"
            style={style}
          />
        ) : (
          <img src={b.url} alt="" className="h-full w-full object-cover" style={style} />
        )}
        <div className="absolute inset-0 bg-black" style={{ opacity: dim }} />
      </div>
      <p className="mt-2 truncate text-sm font-medium">{b.name}</p>
      <label className="mt-1 block text-xs">
        Shows on
        <select
          value={b.scene}
          onChange={(e) => save.mutate({ scene: e.target.value })}
          className="ml-2 min-h-9 rounded border border-line bg-surface px-1"
        >
          {SCENES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-1 block text-xs">
        Keep in view (phone): {Math.round(focusY)}%
        <input
          type="range"
          min={0}
          max={100}
          value={focusY}
          onChange={(e) => setFocusY(Number(e.target.value))}
          onPointerUp={() => save.mutate({ focusY })}
          onKeyUp={() => save.mutate({ focusY })}
          className="block w-full"
        />
      </label>
      <label className="mt-1 block text-xs">
        Darken under the cards: {Math.round(dim * 100)}%
        <input
          type="range"
          min={0}
          max={0.8}
          step={0.05}
          value={dim}
          onChange={(e) => setDim(Number(e.target.value))}
          onPointerUp={() => save.mutate({ dim })}
          onKeyUp={() => save.mutate({ dim })}
          className="block w-full"
        />
      </label>
      <button
        className={`${btnSecondary} mt-2 min-h-11 text-sm`}
        onClick={() => {
          if (confirm(`Delete the background “${b.name}” from this computer?`)) del.mutate();
        }}
      >
        Delete
      </button>
      {(save.error || del.error) && <ErrorNote error={save.error ?? del.error} />}
    </li>
  );
}
