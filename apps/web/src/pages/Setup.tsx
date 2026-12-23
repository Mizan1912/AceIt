import { BackupCard } from "../components/BackupCard";
import { RemindersCard } from "../components/Reminders";
import { AppearanceCard, CharactersCard } from "../components/AppearanceCard";
import { AccountCard } from "../components/SignIn";
import { BackgroundsCard } from "../components/BackgroundsCard";
import { AiProvidersCard } from "../components/AiProviders";
import { AiUsageCard } from "../components/AiUsage";
import { PrayerCard } from "../components/Prayer";
import { PhoneCard } from "../components/PhoneCard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Card, ErrorNote, Loading, PageTitle, btnPrimary } from "../components/ui";
import { api } from "../lib/api";
import { ServerAddressCard } from "../components/ServerSetup";

export function SetupPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const exams = useQuery({ queryKey: ["exams"], queryFn: api.exams });
  const existing = profile.data?.profile;
  const [name, setName] = useState<string | null>(null);
  const [examId, setExamId] = useState<string | null>(null);
  const [year, setYear] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () =>
      api.saveProfile({
        displayName: (name ?? existing?.displayName ?? "").trim(),
        examId: examId ?? existing?.examId ?? exams.data!.exams[0]!.id,
        targetYear:
          (year ?? String(existing?.targetYear ?? ""))
            ? Number(year ?? existing?.targetYear)
            : null,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      void navigate({ to: "/" });
    },
  });

  if (!exams.data || !profile.data) return <Loading />;
  const nameValue = name ?? existing?.displayName ?? "";
  return (
    <div className="mx-auto max-w-md">
      <PageTitle
        title={existing ? "Your profile" : "Welcome to StudyOS"}
        sub={
          existing
            ? undefined
            : "Everything stays on this computer. No account or uploads needed to start."
        }
      />
      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div>
            <label htmlFor="name" className="block text-sm font-medium">
              Your name
            </label>
            <input
              id="name"
              required
              maxLength={80}
              value={nameValue}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-line px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="exam" className="block text-sm font-medium">
              Exam
            </label>
            <select
              id="exam"
              value={examId ?? existing?.examId ?? exams.data.exams[0]?.id}
              onChange={(e) => setExamId(e.target.value)}
              className="mt-1 w-full rounded-md border border-line px-3 py-2"
            >
              {exams.data.exams.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.shortName}, {x.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted">
              Not listed?{" "}
              <Link to="/exams/new" className="text-brand underline">
                Add an exam
              </Link>
            </p>
          </div>
          <div>
            <label htmlFor="year" className="block text-sm font-medium">
              Target exam year (optional)
            </label>
            <input
              id="year"
              inputMode="numeric"
              pattern="20[0-9]{2}"
              value={year ?? String(existing?.targetYear ?? "")}
              onChange={(e) => setYear(e.target.value)}
              className="mt-1 w-full rounded-md border border-line px-3 py-2"
            />
            <p className="mt-1 text-xs text-muted">Picks which syllabus version opens first.</p>
          </div>
          {save.error && <ErrorNote error={save.error} />}
          <button className={btnPrimary} disabled={save.isPending || !nameValue.trim()}>
            {existing ? "Save profile" : "Start studying"}
          </button>
        </form>
      </Card>
      {existing && <RemindersCard />}
      {existing && <PrayerCard />}
      {existing && <PhoneCard />}
      {existing && <AiProvidersCard />}
      {existing && <AiUsageCard />}
      {existing && <AppearanceCard />}
      {existing && <CharactersCard />}
      {existing && <BackgroundsCard />}
      {existing && <AccountCard />}
      {existing && <BackupCard />}
      <ServerAddressCard />
    </div>
  );
}
