/** Android app: Focus mode (native plugin in android/.../FocusPlugin.java). */
import { registerPlugin } from "@capacitor/core";

export interface FocusStatus {
  active: boolean;
  endsAt: number;
  blocked: number;
  lastBlocked: string | null;
  allowed: string[];
}
export interface FocusPlugin {
  permissions(): Promise<{ usage: boolean; overlay: boolean }>;
  openUsageSettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  apps(): Promise<{ apps: { id: string; label: string }[] }>;
  start(o: { minutes: number; allowed: string[] }): Promise<{ endsAt: number }>;
  stop(): Promise<void>;
  status(): Promise<FocusStatus>;
}
export const Focus = registerPlugin<FocusPlugin>("Focus");
