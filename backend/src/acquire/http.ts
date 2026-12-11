/**
 * Polite fetcher (PRD v1.1 U2 fetch, U8 boundaries, U9 failures).
 *
 * - Honours robots.txt for our user agent.
 * - At most one request per domain at a time, with a delay between requests.
 * - Retries transient failures (network errors, 429, 5xx) with backoff and
 *   honours Retry-After. Never tries to get round a login, paywall or CAPTCHA:
 *   those are reported as "blocked" so a person can look.
 * - Optional headless-browser fallback for pages that need JavaScript.
 */
import { readFileSync } from "node:fs";
import http from "node:http";
import tls from "node:tls";
import robotsParser from "robots-parser";
import { Agent, EnvHttpProxyAgent, fetch as undiciFetch, type Dispatcher } from "undici";
import { hostOf } from "./profile";

export const USER_AGENT =
  "StudyOS-ContentEngine/0.2 (personal study tool; +https://github.com/Mizan1912/AceIt)";
const MAX_BYTES = 40 * 1024 * 1024;
const TIMEOUT_MS = 45_000;

export type FetchOutcome =
  | {
      ok: true;
      url: string;
      finalUrl: string;
      status: number;
      contentType: string;
      body: Buffer;
      method: "http" | "browser";
      lastModified?: string;
    }
  | {
      ok: false;
      url: string;
      status?: number;
      reason: "robots" | "blocked" | "not_found" | "http_error" | "network" | "too_large";
      message: string;
      method: "http" | "browser";
    };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface FetcherOptions {
  perDomainDelayMs?: number;
  retries?: number;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
  respectRobots?: boolean;
  /** Extra trusted root certificates (PEM), for tests or a corporate network. */
  extraRoots?: string[];
}

const CERT_CHAIN_ERRORS = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_GET_ISSUER_CERT",
]);

const errCode = (e: unknown): string =>
  String(
    (e as { cause?: { code?: string }; code?: string })?.cause?.code ??
      (e as { code?: string })?.code ??
      "",
  );

const toPem = (der: Buffer) =>
  `-----BEGIN CERTIFICATE-----\n${der.toString("base64").replace(/(.{64})/g, "$1\n")}\n-----END CERTIFICATE-----\n`;

/** Read the server's certificate chain without trusting it (only to find where the missing link is published). */
function peerChain(host: string, port = 443): Promise<tls.DetailedPeerCertificate> {
  return new Promise((resolve, reject) => {
    const done = (socket: import("node:net").Socket | undefined) => {
      const t = tls.connect(
        { socket, host, servername: host, port, rejectUnauthorized: false },
        () => {
          const c = t.getPeerCertificate(true);
          t.destroy();
          resolve(c);
        },
      );
      t.on("error", reject);
      t.setTimeout(15_000, () => t.destroy(new Error("timeout")));
    };
    const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
    if (!proxy) return done(undefined);
    const pu = new URL(proxy);
    const req = http.request({
      host: pu.hostname,
      port: Number(pu.port),
      method: "CONNECT",
      path: `${host}:${port}`,
    });
    req.on("connect", (_res, socket) => done(socket));
    req.on("error", reject);
    req.end();
  });
}

const aiaIssuerUrls = (c: tls.DetailedPeerCertificate): string[] => {
  const info = (c as unknown as { infoAccess?: Record<string, string[]> }).infoAccess;
  return (info?.["CA Issuers - URI"] ?? []).filter((u) => /^https?:/.test(u));
};

/** Text that suggests a page is a challenge, login wall or CAPTCHA rather than content. */
const BLOCK_MARKERS = [
  /captcha/i,
  /are you a robot/i,
  /unusual traffic/i,
  /verify you are human/i,
  /cf-challenge|challenge-platform/i,
  /access denied/i,
];

export class PoliteFetcher {
  private robots = new Map<string, ReturnType<typeof robotsParser> | null>();
  private nextSlot = new Map<string, number>();
  private delay: number;
  private retries: number;
  private fetchImpl: typeof fetch;
  private respectRobots: boolean;
  private extraRoots: string[];
  /** Intermediate certificates learned from servers that forget to send them. */
  private learned = new Map<string, string[]>();
  private dispatchers = new Map<string, Dispatcher>();

  constructor(opts: FetcherOptions = {}) {
    this.delay = opts.perDomainDelayMs ?? 2500;
    this.retries = opts.retries ?? 3;
    this.respectRobots = opts.respectRobots ?? true;
    this.extraRoots = opts.extraRoots ?? [];
    this.fetchImpl = opts.fetchImpl ?? ((url, init) => this.secureFetch(url, init));
  }

  private caFor(host: string): string[] {
    const extra: string[] = [];
    const f = process.env.NODE_EXTRA_CA_CERTS;
    if (f) {
      try {
        extra.push(readFileSync(f, "utf8"));
      } catch {
        /* unreadable: ignore */
      }
    }
    return [
      ...tls.rootCertificates,
      ...extra,
      ...this.extraRoots,
      ...(this.learned.get(host) ?? []),
    ];
  }

  private dispatcherFor(host: string): Dispatcher {
    let d = this.dispatchers.get(host);
    if (!d) {
      const ca = this.caFor(host);
      d =
        process.env.HTTPS_PROXY || process.env.https_proxy
          ? new EnvHttpProxyAgent({ requestTls: { ca } })
          : new Agent({ connect: { ca } });
      this.dispatchers.set(host, d);
    }
    return d;
  }

  private async secureFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = String(input);
    const host = new URL(url).hostname;
    const run = () =>
      undiciFetch(url, {
        ...(init as object),
        dispatcher: this.dispatcherFor(host),
      } as never) as unknown as Promise<Response>;
    try {
      return await run();
    } catch (e) {
      if (!CERT_CHAIN_ERRORS.has(errCode(e)) || this.learned.has(host)) throw e;
      // The server did not send its intermediate certificate (browsers fetch it themselves).
      // Fetch it from the address inside the certificate, and keep verifying against trusted roots.
      const pems = await this.learnIntermediates(host, Number(new URL(url).port) || 443);
      if (!pems.length) throw e;
      this.learned.set(host, pems);
      this.dispatchers.delete(host);
      return run();
    }
  }

  private async learnIntermediates(host: string, port: number): Promise<string[]> {
    const { X509Certificate } = await import("node:crypto");
    const out: string[] = [];
    let urls = aiaIssuerUrls(await peerChain(host, port));
    for (let hops = 0; hops < 3 && urls.length; hops++) {
      let der: Buffer | null = null;
      for (const u of urls) {
        try {
          const r = await undiciFetch(u, { signal: AbortSignal.timeout(15_000) });
          if (r.ok) {
            der = Buffer.from(await r.arrayBuffer());
            break;
          }
        } catch {
          /* try the next address */
        }
      }
      if (!der) break;
      try {
        new X509Certificate(der); // a proxy error page or HTML is not a certificate
      } catch {
        break;
      }
      out.push(toPem(der));
      // The issuer certificate may itself point further up the chain.
      const m = /CA Issuers - URI:(\S+)/.exec(new X509Certificate(der).infoAccess ?? "");
      urls = m ? [m[1]!] : [];
    }
    return out;
  }

  /** Wait for this domain's turn. Different domains proceed in parallel. */
  private async slot(host: string) {
    const now = Date.now();
    const at = Math.max(now, this.nextSlot.get(host) ?? 0);
    this.nextSlot.set(host, at + this.delay);
    if (at > now) await sleep(at - now);
  }

  async allowed(url: string): Promise<boolean> {
    if (!this.respectRobots) return true;
    const u = new URL(url);
    const key = u.origin;
    if (!this.robots.has(key)) {
      let parsed: ReturnType<typeof robotsParser> | null = null;
      try {
        await this.slot(u.hostname);
        const res = await this.fetchImpl(`${key}/robots.txt`, {
          headers: { "user-agent": USER_AGENT },
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) parsed = robotsParser(`${key}/robots.txt`, await res.text());
      } catch {
        parsed = null; // No robots.txt reachable: treat as allowed.
      }
      this.robots.set(key, parsed);
    }
    const r = this.robots.get(key);
    return r ? r.isAllowed(url, USER_AGENT) !== false : true;
  }

  async get(url: string): Promise<FetchOutcome> {
    if (!(await this.allowed(url))) {
      return {
        ok: false,
        url,
        reason: "robots",
        message: "robots.txt asks crawlers not to fetch this page",
        method: "http",
      };
    }
    const host = hostOf(url);
    let lastErr = "";
    let lastStatus: number | undefined;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      await this.slot(host);
      try {
        const res = await this.fetchImpl(url, {
          redirect: "follow",
          headers: {
            "user-agent": USER_AGENT,
            accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8",
            "accept-language": "en-IN,en;q=0.9",
          },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        lastStatus = res.status;
        if (res.status === 404 || res.status === 410) {
          return {
            ok: false,
            url,
            status: res.status,
            reason: "not_found",
            message: `HTTP ${res.status}`,
            method: "http",
          };
        }
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            url,
            status: res.status,
            reason: "blocked",
            message: `HTTP ${res.status}: the site refused access. Not retried; open it by hand if it matters.`,
            method: "http",
          };
        }
        if (res.status === 429 || res.status >= 500) {
          const ra = Number(res.headers.get("retry-after"));
          lastErr = `HTTP ${res.status}`;
          await sleep(
            Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : 2000 * 2 ** attempt,
          );
          continue;
        }
        if (!res.ok) {
          return {
            ok: false,
            url,
            status: res.status,
            reason: "http_error",
            message: `HTTP ${res.status}`,
            method: "http",
          };
        }
        const len = Number(res.headers.get("content-length") ?? 0);
        if (len > MAX_BYTES) {
          return {
            ok: false,
            url,
            status: res.status,
            reason: "too_large",
            message: `${len} bytes`,
            method: "http",
          };
        }
        const body = Buffer.from(await res.arrayBuffer());
        const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
        if (contentType.includes("html")) {
          const head = body.subarray(0, 20000).toString("utf8");
          if (BLOCK_MARKERS.some((m) => m.test(head)) && head.length < 15000) {
            return {
              ok: false,
              url,
              status: res.status,
              reason: "blocked",
              message:
                "The page is a CAPTCHA or bot check. Not bypassed; open it by hand if it matters.",
              method: "http",
            };
          }
        }
        return {
          ok: true,
          url,
          finalUrl: res.url || url,
          status: res.status,
          contentType,
          body,
          method: "http",
          lastModified: res.headers.get("last-modified") ?? undefined,
        };
      } catch (e) {
        const code = errCode(e);
        lastErr = `${(e as Error).message}${code ? ` (${code})` : ""}`;
        // A certificate problem will not fix itself in a few seconds: stop retrying.
        if (
          code.startsWith("UNABLE_TO") ||
          code.startsWith("ERR_TLS") ||
          code === "CERT_HAS_EXPIRED" ||
          code === "DEPTH_ZERO_SELF_SIGNED_CERT"
        )
          break;
        await sleep(2000 * 2 ** attempt);
      }
    }
    return {
      ok: false,
      url,
      status: lastStatus,
      reason: lastStatus ? "http_error" : "network",
      message: `Gave up after ${this.retries + 1} tries: ${lastErr}`,
      method: "http",
    };
  }
}

/**
 * Render a page in a headless browser, for pages whose content is built by
 * JavaScript. Uses playwright-core with an installed Chromium. Returns null
 * when no browser is available, so callers fall back gracefully.
 */
export async function renderWithBrowser(url: string): Promise<FetchOutcome | null> {
  let chromium: typeof import("playwright-core").chromium;
  try {
    ({ chromium } = await import("playwright-core"));
  } catch {
    return null;
  }
  const executablePath = process.env.STUDYOS_CHROMIUM_PATH || undefined;
  let browser;
  try {
    browser = await chromium
      .launch({ executablePath, channel: executablePath ? undefined : "chrome" })
      .catch(() => chromium.launch({ executablePath }));
  } catch {
    return null;
  }
  try {
    const page = await browser.newPage({ userAgent: USER_AGENT });
    const res = await page.goto(url, { waitUntil: "networkidle", timeout: TIMEOUT_MS });
    const html = await page.content();
    return {
      ok: true,
      url,
      finalUrl: page.url(),
      status: res?.status() ?? 200,
      contentType: "text/html; rendered",
      body: Buffer.from(html, "utf8"),
      method: "browser",
    };
  } catch (e) {
    return { ok: false, url, reason: "network", message: (e as Error).message, method: "browser" };
  } finally {
    await browser.close();
  }
}
