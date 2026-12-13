import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PageTitle, btnPrimary, btnSecondary, QuestionText } from "../components/ui";
import { api } from "../lib/api";
import { apiUrl, sessionHeaders } from "../lib/server";

/*
 * Offline practice. Questions (with answers) are downloaded into this device's
 * storage, practised with no connection, and the answers are saved to your
 * history the next time the app can reach StudyOS.
 */

interface PackQuestion {
  id: string;
  stem: string;
  options: { key: string; text: string }[];
  answerKey: string;
  explanation: string | null;
  topicId: string;
  topic: string;
  subject: string;
  reason: "mistake" | "practising" | "mixed";
}
interface Pack {
  downloadedAt: string;
  questions: PackQuestion[];
}
interface OfflineAnswer {
  questionId: string;
  selected: string;
  at: string;
}

const PACK_KEY = "studyos.offline.pack";
const ANSWERS_KEY = "studyos.offline.answers";
const DONE_KEY = "studyos.offline.done";

const load = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const store = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v));

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

const REASON: Record<PackQuestion["reason"], string> = {
  mistake: "Mistake to revise",
  practising: "Topic you are practising",
  mixed: "Mixed practice",
};

export function OfflinePage() {
  const qc = useQueryClient();
  const online = useOnline();
  const [pack, setPack] = useState<Pack | null>(() => load<Pack | null>(PACK_KEY, null));
  const [answers, setAnswers] = useState<OfflineAnswer[]>(() => load(ANSWERS_KEY, []));
  /** Question ids answered from this pack, saved or not. */
  const [done, setDone] = useState<string[]>(() => load(DONE_KEY, []));
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<"download" | "sync" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const remaining = pack?.questions.filter((q) => !done.includes(q.id)) ?? [];
  const current = remaining[0];
  const right = answers.filter((a) => {
    const q = pack?.questions.find((x) => x.id === a.questionId);
    return q && q.answerKey === a.selected;
  }).length;

  const download = async () => {
    setBusy("download");
    setMessage(null);
    try {
      const res = await fetch(apiUrl("/api/offline/pack?count=100"), {
        headers: sessionHeaders(),
      });
      if (!res.ok) throw new Error(`StudyOS answered ${res.status}`);
      const p = (await res.json()) as Pack;
      store(PACK_KEY, p);
      store(DONE_KEY, []);
      setPack(p);
      setDone([]);
      setPicked(null);
      setMessage(`Downloaded ${p.questions.length} questions. They work with no connection now.`);
    } catch {
      setMessage("Could not reach StudyOS to download questions. Try again when connected.");
    } finally {
      setBusy(null);
    }
  };

  const sync = async () => {
    setBusy("sync");
    setMessage(null);
    let saved = 0;
    try {
      let left = [...answers];
      while (left.length) {
        const chunk = left.slice(0, 60);
        const day = new Date(chunk[0]!.at).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
        });
        const a = await api.startPracticeQuestions(
          chunk.map((x) => x.questionId),
          `Offline practice · ${day}`,
        );
        for (const x of chunk) {
          if (a.questions.some((q) => q.id === x.questionId))
            await api.saveAnswer(a.id, x.questionId, { selected: x.selected });
        }
        await api.submit(a.id);
        saved += chunk.length;
        left = left.slice(chunk.length);
        store(ANSWERS_KEY, left);
        setAnswers(left);
      }
      void qc.invalidateQueries();
      setMessage(`Saved ${saved} answers to your history. Mistakes went to the notebook.`);
    } catch {
      setMessage(
        saved
          ? `Saved ${saved}; the rest will be saved next time you are connected.`
          : "Could not reach StudyOS. Your answers are kept on this device; try again when connected.",
      );
    } finally {
      setBusy(null);
    }
  };

  const answer = (key: string) => {
    if (!current || picked) return;
    setPicked(key);
    const next = [
      ...answers,
      { questionId: current.id, selected: key, at: new Date().toISOString() },
    ];
    store(ANSWERS_KEY, next);
    setAnswers(next);
  };
  const nextQuestion = () => {
    if (!current) return;
    const d = [...done, current.id];
    store(DONE_KEY, d);
    setDone(d);
    setPicked(null);
  };

  return (
    <>
      <PageTitle
        title="Practise offline"
        sub="Download questions while connected, then practise anywhere. Your answers are saved to your history when the app is connected again."
      />

      <div className="mb-4 rounded-lg border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 text-sm">
          <span className="inline-flex items-center gap-2 font-medium">
            <span
              aria-hidden
              className={`h-2.5 w-2.5 rounded-full ${online ? "bg-ok" : "bg-muted"}`}
            />
            {online ? "Connected" : "No connection"}
          </span>
          <span className="text-muted">
            {pack
              ? `${pack.questions.length} questions on this device · ${remaining.length} left`
              : "No questions downloaded yet"}
          </span>
          {answers.length > 0 && (
            <span className="font-medium text-warn">
              {answers.length} answer{answers.length === 1 ? "" : "s"} not saved yet
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2 px-4 py-3">
          <button
            className={`${pack ? btnSecondary : btnPrimary} min-h-11`}
            disabled={!online || busy !== null}
            onClick={() => void download()}
          >
            {busy === "download"
              ? "Downloading…"
              : pack
                ? "Download a fresh set of 100"
                : "Download 100 questions"}
          </button>
          {answers.length > 0 && (
            <button
              className={`${btnPrimary} min-h-11`}
              disabled={!online || busy !== null}
              onClick={() => void sync()}
            >
              {busy === "sync" ? "Saving…" : `Save ${answers.length} answers to my history`}
            </button>
          )}
        </div>
        {message && (
          <p role="status" className="border-t border-line px-4 py-2 text-sm">
            {message}
          </p>
        )}
        {!online && !pack && (
          <p className="border-t border-line px-4 py-2 text-sm text-muted">
            Connect once to download questions; after that this page works without a connection.
          </p>
        )}
      </div>

      {pack && current && (
        <div className="rounded-lg border border-line bg-surface p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>
              Question {done.length + 1} of {pack.questions.length}
            </span>
            <span>·</span>
            <span>
              {current.subject} › {current.topic}
            </span>
            <span className="rounded bg-canvas px-1.5 py-0.5">{REASON[current.reason]}</span>
          </div>
          <QuestionText stem={current.stem} className="font-medium" />
          <ul className="mt-3 space-y-2">
            {current.options.map((o) => {
              const isAnswer = picked && o.key === current.answerKey;
              const isWrong = picked === o.key && o.key !== current.answerKey;
              return (
                <li key={o.key}>
                  <button
                    disabled={!!picked}
                    onClick={() => answer(o.key)}
                    className={`min-h-11 w-full rounded-md border px-3 py-2 text-left text-sm ${
                      isAnswer
                        ? "border-ok bg-green-50"
                        : isWrong
                          ? "border-bad bg-red-50"
                          : "border-line hover:bg-canvas"
                    }`}
                  >
                    <span className="mr-2 font-semibold">{o.key}.</span>
                    {o.text}
                  </button>
                </li>
              );
            })}
          </ul>
          {picked && (
            <div
              role="status"
              className={`mt-3 rounded-md p-3 text-sm ${picked === current.answerKey ? "bg-green-50" : "bg-red-50"}`}
            >
              <strong>
                {picked === current.answerKey
                  ? "Correct."
                  : `Not this time. The answer is ${current.answerKey}.`}
              </strong>
              {current.explanation && <p className="mt-1">{current.explanation}</p>}
            </div>
          )}
          {picked && (
            <button className={`${btnPrimary} mt-3 min-h-11`} onClick={nextQuestion}>
              Next question
            </button>
          )}
        </div>
      )}

      {pack && !current && (
        <div className="rounded-lg border border-line bg-surface px-4 py-8 text-center">
          <p className="font-medium">You finished this set.</p>
          <p className="mt-1 text-sm text-muted">
            {done.length} answered
            {answers.length > 0
              ? `, ${right} right among the ${answers.length} not saved yet`
              : ", all saved"}
            .{" "}
            {answers.length > 0
              ? online
                ? "Save your answers, then download a fresh set."
                : "Connect to save them."
              : "Download a fresh set to keep going."}
          </p>
        </div>
      )}
    </>
  );
}
