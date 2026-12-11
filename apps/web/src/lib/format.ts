export const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);
export const marks = (n: number | null) =>
  n === null ? "–" : Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h > 0 ? `${h}:` : ""}${String(m).padStart(h > 0 ? 2 : 1, "0")}:${String(sec).padStart(2, "0")}`;
};
