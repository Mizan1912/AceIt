import type { ReactNode } from "react";
import {
  PROVENANCE_INFO,
  VERIFICATION_LABELS,
  type ProvenanceClass,
  type SourceDto,
  type VerificationStatus,
} from "@studyos/shared";

export function Card({
  children,
  className = "",
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`card rounded-lg border border-line bg-surface p-5 ${className}`}>
      {children}
    </section>
  );
}

export function PageTitle({
  title,
  sub,
  actions,
}: {
  title: string;
  sub?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-title mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      {actions}
    </div>
  );
}

const btn =
  "btn-fx inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50";
export const btnPrimary = `${btn} bg-brand text-white hover:bg-brand-dark`;
export const btnSecondary = `${btn} border border-line bg-surface hover:bg-canvas`;
export const btnDanger = `${btn} bg-bad text-white hover:opacity-90`;

export function Pill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "ok" | "warn" | "bad" | "info";
}) {
  const tones = {
    neutral: "bg-canvas text-muted border-line",
    ok: "bg-green-50 text-ok border-green-200",
    warn: "bg-amber-50 text-warn border-amber-200",
    bad: "bg-red-50 text-bad border-red-200",
    info: "bg-blue-50 text-brand border-blue-200",
  };
  return (
    <span
      className={`pill inline-block rounded-full border px-2.5 py-0.5 text-[13px] font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function ProvenanceBadge({ cls }: { cls: ProvenanceClass }) {
  const info = PROVENANCE_INFO[cls];
  const tone =
    cls === "actual_pyq" || cls === "third_party_pyq_corroborated"
      ? "ok"
      : cls === "ai_generated" || cls === "memory_based" || cls === "third_party_pyq"
        ? "warn"
        : "info";
  return (
    <span title={info.description}>
      <Pill tone={tone}>{info.label}</Pill>
    </span>
  );
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const tone =
    status === "verified"
      ? "ok"
      : status === "disputed"
        ? "bad"
        : status === "superseded"
          ? "neutral"
          : "warn";
  return <Pill tone={tone}>{VERIFICATION_LABELS[status]}</Pill>;
}

/** Shows where a fact came from, how far it was checked and when. */
export function SourceLine({
  sourceIds,
  sources,
  status,
  checked,
}: {
  sourceIds: string[];
  sources: SourceDto[];
  status: VerificationStatus;
  checked: string;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      <VerificationBadge status={status} />
      <span>Checked {checked}</span>
      <span>
        Source:{" "}
        {sourceIds.map((id, i) => {
          const s = sources.find((x) => x.id === id);
          return (
            <span key={id}>
              {i > 0 && ", "}
              {s ? (
                <a className="text-brand underline" href={s.url} target="_blank" rel="noreferrer">
                  {s.publisher}
                  {s.kind === "official" ? " (official)" : ""}
                </a>
              ) : (
                id
              )}
            </span>
          );
        })}
      </span>
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  return (
    <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-bad">
      {error instanceof Error ? error.message : "Something went wrong."} Try again, or reload the
      page.
    </div>
  );
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return (
    <p className="loading text-sm text-muted" role="status">
      <span className="loader" aria-hidden />
      {what}…
    </p>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty rounded-lg border border-dashed border-line p-8 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {note && <div className="mt-0.5 text-xs text-muted">{note}</div>}
    </div>
  );
}

/** "__word__" in a stem marks a word the paper underlines (set in review when the copy lost it). */
function withUnderlines(text: string) {
  return text.split(/__(.+?)__/g).map((part, i) =>
    i % 2 ? (
      <u key={i} className="decoration-2 underline-offset-2">
        {part}
      </u>
    ) : (
      part
    ),
  );
}

/** A question's shared directions (stored as the stem's first line) and the question itself. */
export function splitStem(stem: string): { instruction: string | null; body: string } {
  const parts = stem.split("\n");
  // Only the parser's "directions\nquestion" shape; multi-line stems are shown as written.
  if (parts.length === 2 && parts[0]!.trim().length >= 15)
    return { instruction: parts[0]!.trim(), body: parts[1]! };
  return { instruction: null, body: stem };
}

export function QuestionText({
  stem,
  className = "",
  compact = false,
  figureUrl,
}: {
  stem: string;
  className?: string;
  /** One clamped block for lists. */
  compact?: boolean;
  /** The question's figure (QST-05), shown under the text. */
  figureUrl?: string | null;
}) {
  const { instruction, body } = splitStem(stem);
  if (compact)
    return (
      <span className={className}>
        {instruction && <span className="text-muted">{instruction} — </span>}
        {withUnderlines(body)}
      </span>
    );
  return (
    <div className={className}>
      {instruction && <p className="mb-2 text-sm font-normal text-muted">{instruction}</p>}
      <p className="whitespace-pre-wrap">{withUnderlines(body)}</p>
      {figureUrl && (
        <img
          src={figureUrl}
          alt="Figure for this question"
          className="mt-2 max-h-80 max-w-full rounded-md border border-line bg-white object-contain"
        />
      )}
    </div>
  );
}
