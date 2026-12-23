/** Android app: phone extras (native plugin in android/.../PhonePlugin.java). */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export interface Shared {
  text?: string;
  /** data: URL of a shared picture. */
  image?: string;
}

export interface UsageReport {
  apps: { id: string; label: string; minutes: number }[];
  totalMinutes: number;
  days: number;
}

interface PhonePlugin {
  takeShared(): Promise<{ shared?: Shared }>;
  addListener(event: "shared", fn: (s: Shared) => void): Promise<PluginListenerHandle>;
  lockAvailable(): Promise<{ available: boolean }>;
  unlock(o?: { reason?: string }): Promise<{ ok: boolean; message?: string }>;
  setWidget(o: { title: string; line1: string; line2: string }): Promise<void>;
  usage(o?: { days?: number }): Promise<UsageReport>;
}

export const Phone = registerPlugin<PhonePlugin>("Phone");

/** Settings kept on this phone. */
export const LOCK_KEY = "aceit.lock";
export const QUICK_KEY = "aceit.quickq";
export const SHARED_KEY = "aceit.shared";
