import { useState } from "react";
import { getTheme, isPlain, setPlain, setTheme, type Theme } from "../lib/appearance";
import { Card } from "./ui";

/** Light or dark, and plain mode without XP (PRD 15.1, GAME-06). Saved on this device. */
export function AppearanceCard() {
  const [theme, setThemeState] = useState<Theme>(getTheme());
  const [plain, setPlainState] = useState(isPlain());
  return (
    <Card className="mt-4">
      <h2 className="font-semibold">Appearance</h2>
      <fieldset className="mt-2 min-w-0">
        <legend className="text-sm font-medium">Theme</legend>
        <div className="mt-1 grid grid-cols-3 gap-2">
          {(
            [
              ["system", "Same as device"],
              ["light", "Light"],
              ["dark", "Dark"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={theme === v}
              onClick={() => {
                setTheme(v);
                setThemeState(v);
              }}
              className={`min-h-11 rounded-md border px-2 text-sm ${theme === v ? "border-brand bg-blue-50 font-medium text-brand" : "border-line hover:border-brand"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="mt-3 flex min-h-11 items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-5 w-5"
          checked={plain}
          onChange={(e) => {
            setPlain(e.target.checked);
            setPlainState(e.target.checked);
          }}
        />
        <span>
          <span className="block text-sm font-medium">Plain mode</span>
          <span className="block text-xs text-muted">Hide levels, XP and quests.</span>
        </span>
      </label>
    </Card>
  );
}
