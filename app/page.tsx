import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { converse } from "../lib/conversation";
import type { PendingConversation } from "../lib/conversation";
import type { ComponentProps } from "react";
import Operations from "./Operations";
import Team, { type TeamSession } from "./Team";
import { useAppearance } from "./appearance";
import { newRecordId as uuid, workerBalance } from "../lib/operations";
type OperationalView = ComponentProps<typeof Operations>["state"];
type SiteState = Omit<OperationalView, "reminders"> & {
  reminders: (OperationalView["reminders"][number] & {
    description?: string;
    entity?: string;
  })[];
};

type View =
  | "dashboard"
  | "inventory"
  | "labour"
  | "expenses"
  | "reminders"
  | "progress"
  | "reports"
  | "settings";
type Mode = "personal" | "demo" | "team";
function chatScope(mode: Mode, session: TeamSession | null) {
  if (mode !== "team") return mode;
  return session
    ? "team:" + JSON.stringify([session.site.name, session.user.username])
    : "";
}
function clearOtherTeamChats(keep: string) {
  try {
    const prefix = "sitesathi-chat-team:";
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(prefix) && key !== "sitesathi-chat-" + keep)
        sessionStorage.removeItem(key);
    }
  } catch {}
}

type Payload = Record<string, unknown>;
type Preview = { title: string; fields: [string, string][]; payload: Payload };
type SpeechResult = {
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
};
type Recognizer = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechResult) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type VoiceWindow = Window & {
  SpeechRecognition?: new () => Recognizer;
  webkitSpeechRecognition?: new () => Recognizer;
};
const menu: [View, string, string][] = [
  ["dashboard", "Overview", "overview"],
  ["inventory", "Inventory", "box"],
  ["labour", "Labour", "users"],
  ["expenses", "Expenses", "wallet"],
  ["reminders", "Reminders", "bell"],
  ["progress", "Progress & safety", "shield"],
  ["reports", "Reports", "chart"],
];
const langs = ["Hinglish", "हिन्दी", "English"];
const dateLabel = (v: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(v));
const rupees = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  })
    .format(n)
    .replace(/\.00$/, "");
type ConversationSnapshot = {
  pending: PendingConversation | null;
  history: { text: string; reply: string }[];
};
function restoreConversation(mode: string): ConversationSnapshot {
  const empty = { pending: null, history: [] };
  try {
    const stored = sessionStorage.getItem("sitesathi-chat-" + mode);
    if (!stored) return empty;
    const value = JSON.parse(stored);
    if (
      !Array.isArray(value.history) ||
      !value.history.every(
        (row: { text?: unknown; reply?: unknown }) =>
          row && typeof row.text === "string" && typeof row.reply === "string",
      )
    )
      return empty;
    if (value.pending && !Array.isArray(value.pending.commands)) return empty;
    return {
      history: value.history.slice(-40),
      pending: value.pending ?? null,
    };
  } catch {
    return empty;
  }
}
const modeHeaders = (mode: Mode, session: TeamSession | null = null) => ({
  ...(mode === "team" && session
    ? { "x-site-username": session.user.username }
    : {}),
  "Content-Type": "application/json",
  "x-site-mode": mode,
});
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const shapes: Record<string, ReactNode> = {
    overview: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
    box: (
      <>
        <path d="m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M2 21v-3a7 7 0 0 1 14 0v3m1-16a3 3 0 0 1 0 6m2 3a6 6 0 0 1 3 6" />
      </>
    ),
    wallet: (
      <>
        <rect x="2" y="6" width="20" height="14" rx="3" />
        <path d="m4 6 12-4v4m6 6h-6v4h6" />
      </>
    ),
    bell: (
      <>
        <path d="M4 17h16l-2.5-4V9a5.5 5.5 0 0 0-11 0v4zM10 20a2 2 0 0 0 4 0" />
      </>
    ),
    shield: (
      <>
        <path d="m12 2 8 3v7c0 5-4 8-8 10-4-2-8-5-8-10V5z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    chart: (
      <>
        <path d="M4 3v18h17M8 16v-4m5 4V7m5 9v-7" />
      </>
    ),
    settings: (
      <>
        <path d="M3 6h18M3 12h18M3 18h18" />
        <circle cx="8" cy="6" r="2" />
        <circle cx="16" cy="12" r="2" />
        <circle cx="10" cy="18" r="2" />
      </>
    ),
    mic: (
      <>
        <rect x="8" y="2" width="8" height="13" rx="4" />
        <path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-4 0h8" />
      </>
    ),
    arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
    send: <path d="m3 4 19 8-19 8 4-8zM7 12h13" />,
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M7 3v4m10-4v4M3 10h18" />
      </>
    ),
    helmet: (
      <>
        <path d="M3 16h18v4H3zM5 16v-2a7 7 0 0 1 4-6m6 0a7 7 0 0 1 4 6v2M10 12V5h4v7" />
      </>
    ),
    sound: (
      <>
        <path d="M3 9h4l5-4v14l-5-4H3zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
      </>
    ),
    history: (
      <>
        <path d="M3 10a9 9 0 1 1 1 7M3 4v6h6m3-4v6l4 2" />
      </>
    ),
    menu: <path d="M3 6h18M3 12h18M3 18h18" />,
    chevron: <path d="m9 5 7 7-7 7" />,
    globe: (
      <>
        <circle cx="12" cy="12" r="9" />
        <ellipse cx="12" cy="12" rx="4" ry="9" />
        <path d="M3 12h18" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {shapes[name]}
    </svg>
  );
}
function Brand() {
  return (
    <div className="brand">
      <span className="brandMark">
        <Icon name="helmet" size={25} />
      </span>
      Site<span>Sathi</span>
    </div>
  );
}
function Skyline() {
  return (
    <svg
      className="skyline"
      aria-hidden="true"
      viewBox="0 0 370 180"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
    >
      <path d="M0 169h370M0 174h370M18 168V113h51v55m-44-45h37m-37 11h37m-37 11h37m-37 11h37M83 168V84h62v84m-59-69h56m-56 14h56m-56 14h56m-56 14h56m-56 14h56M102 84v84m25-84v84M210 169V67h83v102m-82-85h81m-81 17h81m-81 17h81m-81 17h81m-81 17h81m-62-85v102m20-102v102m20-102v102M303 169v-48h45v48m-39-36h34m-34 12h34m-34 12h34M157 168V32h13v136m-13-1 13-14-13-13 13-13-13-13 13-13-13-13 13-13-13-13 13-13-13-13M104 32h155l-6-6H104zM112 26l50-20 79 20m-79-20v20m0-20-6 20m6-20 8 20M246 32v20m0 0v4a3 3 0 0 0 6 0M108 32v10h16V32" />
    </svg>
  );
}
function Wave() {
  return (
    <span className="wave" aria-hidden="true">
      {Array.from({ length: 43 }, (_, i) => (
        <i
          key={i}
          style={{
            height:
              6 + Math.abs(Math.sin(i * 2.12) * Math.cos(i * 0.21)) * 35 + "px",
          }}
        />
      ))}
    </span>
  );
}
function getPref(k: string, fallback: string) {
  try {
    return localStorage.getItem("sitesathi-" + k) || fallback;
  } catch {
    return fallback;
  }
}
function putPref(k: string, v: string) {
  try {
    localStorage.setItem("sitesathi-" + k, v);
  } catch {}
}
function FormField({
  name,
  label,
  type = "text",
  value,
  required = true,
}: {
  name: string;
  label: string;
  type?: string;
  value?: string;
  required?: boolean;
}) {
  return (
    <label className="field">
      {label}
      <input
        name={name}
        type={type}
        defaultValue={value}
        required={required}
        min={type === "number" ? "0" : undefined}
        step={type === "number" ? "0.01" : undefined}
      />
    </label>
  );
}
function draftFields(command: Payload): [string, string][] {
  const fields: [string, string][] = Object.entries(command)
    .filter(
      ([key, value]) =>
        !["id", "kind", "requestId"].includes(key) &&
        value !== undefined &&
        value !== null &&
        value !== "",
    )
    .map(([key, value]) => [
      key === "dueAt" ? "Due (IST)" : key.replace(/([A-Z])/g, " $1"),
      key === "dueAt" ? dateLabel(String(value)) : String(value),
    ]);
  if (command.kind === "delivery") {
    const { expected, received, damaged } = command;
    if (typeof expected === "number" && typeof received === "number") {
      fields.push(
        ["Missing", String(Math.max(0, expected - received))],
        ["Excess", String(Math.max(0, received - expected))],
      );
    }
    if (typeof received === "number" && typeof damaged === "number")
      fields.push(["Usable", String(received - damaged)]);
  }
  if (
    command.kind === "wage" &&
    typeof command.amount === "number" &&
    typeof command.paid === "number"
  )
    fields.push(["Pending", rupees(command.amount - command.paid)]);
  return fields;
}
const isoIndia = (s: string) => new Date(s + ":00+05:30").toISOString();
const localIndia = (iso: string) =>
  new Date(Date.parse(iso) + 19800000).toISOString().slice(0, 16);
export default function SiteSathi() {
  const [appearance, changeAppearance] = useAppearance();
  const [welcome, setWelcome] = useState(
    () => getPref("welcome", "") !== "done",
  );
  const [language, setLanguage] = useState(() =>
    getPref("language", "Hinglish"),
  );
  const [mode, setMode] = useState<Mode>(() => {
    const previous = getPref("mode", "personal");
    return previous === "team" || previous === "demo" ? previous : "personal";
  });
  const [team, setTeam] = useState<TeamSession | null>(null);
  const [teamAvailable, setTeamAvailable] = useState(true);
  const [showAccount, setShowAccount] = useState(false);
  const teamRef = useRef<TeamSession | null>(null);
  const accountEpoch = useRef(0);
  const scopeEpoch = useRef(0);
  const dataEpoch = useRef(0);
  const writes = useRef(0);
  const refreshAccount = useRef<() => void>(() => {});
  const accountObserved = useRef<(s: TeamSession | null) => void>(() => {});
  const scope = chatScope(mode, team);
  const [sound, setSound] = useState(() => getPref("sound", "on") === "on");
  const readScreen = (): View => {
    const saved = window.history.state?.siteSathiScreen;
    return saved === "settings" || menu.some(([key]) => key === saved)
      ? saved
      : "dashboard";
  };
  const [view, setView] = useState<View>(readScreen);
  const [canGoBack, setCanGoBack] = useState(
    () => !!window.history.state?.siteSathiPrevious,
  );
  const [drawer, setDrawer] = useState(false);
  const [state, setState] = useState<SiteState | null>(null);
  const [reload, setReload] = useState(0);
  const [text, setText] = useState("");
  const [initialChat] = useState(() => restoreConversation(scope));
  const [pending, setPending] = useState<PendingConversation | null>(
    initialChat.pending,
  );
  const [history, setHistory] = useState(initialChat.history);
  useEffect(() => {
    try {
      if (!scope) return;
      sessionStorage.setItem(
        "sitesathi-chat-" + scope,
        JSON.stringify({ pending, history: history.slice(-40) }),
      );
    } catch {
      /* Conversation remains available in memory. */
    }
  }, [scope, pending, history]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [reschedule, setReschedule] = useState("");
  const [clock, setClock] = useState(Date.now);
  const [alerts, setAlerts] = useState(() => getPref("alerts", "off") === "on");
  const [filter, setFilter] = useState("");
  const spoken = useRef<Recognizer | null>(null);
  const lock = useRef(false);
  const notifications = useRef(new Set<string>());
  const latest = useRef<(v: string) => void>(() => {});
  const input = useRef<HTMLInputElement>(null);
  const reviewRef = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (preview) reviewRef.current?.focus();
  }, [preview]);
  useEffect(() => {
    if (!drawer) return;
    document
      .querySelector<HTMLButtonElement>(
        '.sidebar nav button[aria-current="page"], .sidebar nav button',
      )
      ?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawer(false);
        requestAnimationFrame(() => menuButton.current?.focus());
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [drawer]);
  const currentMode = useRef(mode);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 30000);
    return () => {
      clearInterval(timer);
      if (spoken.current) {
        spoken.current.onend = null;
        spoken.current.abort();
        spoken.current = null;
      }
      window.speechSynthesis?.cancel();
    };
  }, []);
  useEffect(() => {
    let active = true;
    async function refresh() {
      const version = ++accountEpoch.current;
      try {
        const r = await fetch("/api/team", { cache: "no-store" });
        const session = await r.json();
        if (!active || version !== accountEpoch.current) return;
        if (r.status === 503) {
          setTeamAvailable(false);
          accountObserved.current(null);
          return;
        }
        if (!r.ok) throw new Error("Unable to check supervisor account.");
        setTeamAvailable(true);
        accountObserved.current(session.user ? session : null);
      } catch {
        if (
          active &&
          version === accountEpoch.current &&
          currentMode.current === "team" &&
          !teamRef.current
        )
          setError("Unable to check your shared site. Retry when connected.");
      }
    }
    refreshAccount.current = () => {
      void refresh();
    };
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const changed = (event: StorageEvent) => {
      if (event.key === "sitesathi-account-change") void refresh();
    };
    void refresh();
    const timer = window.setInterval(visible, 15000);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("storage", changed);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("storage", changed);
    };
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    const workspace = scopeEpoch.current;
    if (!scope) return;
    async function load() {
      if (writes.current > 0 || ctrl.signal.aborted) return;
      const version = ++dataEpoch.current;
      const current = () =>
        !ctrl.signal.aborted &&
        version === dataEpoch.current &&
        workspace === scopeEpoch.current;
      try {
        const response = await fetch("/api/site", {
          headers: modeHeaders(mode, teamRef.current),
          signal: ctrl.signal,
          cache: "no-store",
        });
        if (!response.ok) {
          if (
            current() &&
            mode === "team" &&
            (response.status === 401 || response.status === 409)
          ) {
            setState(null);
            refreshAccount.current();
          }
          throw new Error("Unable to load this workspace.");
        }
        const result = await response.json();
        if (current()) setState(result);
      } catch (e) {
        if (current())
          setError(
            e instanceof Error
              ? e.message
              : "Could not refresh this workspace.",
          );
      }
    }
    setError("");
    void load();
    const visible = () => {
      if (document.visibilityState === "visible") void load();
    };
    if (mode !== "team") return () => ctrl.abort();
    const timer = window.setInterval(visible, 10000);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      ctrl.abort();
      clearInterval(timer);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [scope, mode, reload]);
  useEffect(() => {
    if (
      !state ||
      !alerts ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    for (const r of state.reminders) {
      const key = mode + r.id + r.dueAt;
      if (
        !r.completed &&
        Date.parse(r.dueAt) <= clock &&
        !notifications.current.has(key)
      ) {
        notifications.current.add(key);
        try {
          new Notification("SiteSathi reminder", { body: r.title });
        } catch {}
      }
    }
  }, [state, clock, alerts, mode]);
  useEffect(() => {
    const restore = () => {
      showScreen(readScreen());
      setCanGoBack(!!window.history.state?.siteSathiPrevious);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function navigate(next: View) {
    if (next !== view) {
      window.history.pushState(
        { siteSathiScreen: next, siteSathiPrevious: true },
        "",
      );
      setCanGoBack(true);
    }
    showScreen(next);
  }
  function showScreen(next: View) {
    if (spoken.current) {
      spoken.current.onresult = null;
      spoken.current.onerror = null;
      spoken.current.onend = null;
      spoken.current.abort();
      spoken.current = null;
    }
    setRecording(false);
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    setView(next);
    setDrawer(false);
    setReschedule("");
    setFilter("");
    setPreview(null);
    setError("");
    setNotice("");
    window.scrollTo(0, 0);
  }
  function say(v: string) {
    if (!sound || !window.speechSynthesis) return;
    if (spoken.current) {
      spoken.current.onend = null;
      spoken.current.abort();
      spoken.current = null;
    }
    const u = new SpeechSynthesisUtterance(v);
    u.lang = language === "English" ? "en-IN" : "hi-IN";
    u.onstart = () => setSpeaking(true);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }
  async function post(payload: Payload) {
    const workspace = scopeEpoch.current;
    const version = ++dataEpoch.current;
    writes.current++;
    try {
      const r = await fetch("/api/site", {
        method: "POST",
        headers: modeHeaders(mode, teamRef.current),
        body: JSON.stringify(payload),
      });
      const result = await r.json();
      if (workspace !== scopeEpoch.current)
        throw new Error("The workspace changed.");
      if (!r.ok) {
        if (mode === "team" && (r.status === 401 || r.status === 409))
          refreshAccount.current();
        throw new Error(result.error || "Could not save. Please try again.");
      }
      if (dataEpoch.current === version) setState(result);
      return result;
    } finally {
      writes.current--;
      if (
        !writes.current &&
        workspace === scopeEpoch.current &&
        dataEpoch.current !== version
      )
        setReload((n) => n + 1);
    }
  }
  async function commit(p: Preview) {
    const workspace = scopeEpoch.current;
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await post(p.payload);
      if (workspace !== scopeEpoch.current) return;
      if (p.payload.kind === "resetDemo") {
        setPending(null);
        setHistory([]);
      }
      setPreview(null);
      setReschedule("");
      setNotice("Saved to your workspace.");
    } catch (e) {
      if (workspace === scopeEpoch.current)
        setError(e instanceof Error ? e.message : "Save failed. Try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function send(raw: string) {
    const workspace = scopeEpoch.current;
    const message = raw.trim();
    if (!message || !state || lock.current) return;
    setText("");
    setError("");
    setNotice("");
    setPreview(null);
    const replyLanguage =
      language === "English" ? "en" : language === "हिन्दी" ? "hi" : "hinglish";
    const result = converse(message, pending, state, undefined, replyLanguage);
    if (result.commands.length) {
      lock.current = true;
      setBusy(true);
      try {
        const commands = result.commands;
        await post(
          commands.length === 1
            ? { ...commands[0] }
            : { kind: "batch", id: commands[0].id, commands },
        );
      } catch (e) {
        if (workspace !== scopeEpoch.current) return;
        setError(
          e instanceof Error ? e.message : "Save failed. Please try again.",
        );
        return;
      } finally {
        lock.current = false;
        setBusy(false);
      }
    }
    if (workspace !== scopeEpoch.current) return;
    setPending(result.pending);
    setHistory((h) => [...h, { text: message, reply: result.reply }]);
    say(result.reply);
  }
  latest.current = (v) => {
    void send(v);
  };
  function microphone() {
    if (recording) {
      spoken.current?.stop();
      return;
    }
    const w = window as VoiceWindow,
      Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setNotice(
        "Voice input is unavailable in this browser. Type your command below.",
      );
      input.current?.focus();
      return;
    }
    window.speechSynthesis?.cancel();
    const rec = new Ctor();
    spoken.current = rec;
    rec.lang = language === "English" ? "en-IN" : "hi-IN";
    rec.interimResults = true;
    const editingDelivery = pending?.commands.some(command => command.kind === "delivery") ?? false;
    rec.continuous = editingDelivery;
    let finalText = "";
    let finishTimer: ReturnType<typeof setTimeout> | undefined;
    function finish() {
      clearTimeout(finishTimer);
      if (spoken.current !== rec) return;
      spoken.current = null;
      rec.onresult = rec.onerror = rec.onend = null;
      setRecording(false);
      if (finalText.trim()) latest.current(finalText);
    }
    let startedAt = Date.now();
    let retried = false;
    let retryOnEnd = false;
    setNotice("");
    setError("");
    rec.onresult = (e) => {
      if (spoken.current !== rec) return;
      clearTimeout(finishTimer);
      const items = Array.from(e.results);
      const value = items.map((x) => x[0].transcript).join(" ");
      setText(value);
      finalText = items.filter(x => x.isFinal).map(x => x[0].transcript).join(" ");
      if (items.every((x) => x.isFinal)) {
        const stop = () => {
          if (spoken.current !== rec) return;
          rec.stop();
          finish();
        };
        if (!editingDelivery) stop();
        else if (!/(?:\bnahi[n]?|\bno|नहीं|नही)[\s,.!।]*$/iu.test(value))
          finishTimer = setTimeout(stop, 1500);
      }
    };
    rec.onerror = (e) => {
      if (spoken.current !== rec) return;
      clearTimeout(finishTimer);
      finalText = "";
      if (
        e.error === "no-speech" &&
        !retried &&
        Date.now() - startedAt < 1500
      ) {
        retried = true;
        retryOnEnd = true;
        return;
      }
      setRecording(false);
      if (e.error === "aborted") return;
      const messages: Record<string, string> = {
        "not-allowed":
          "Microphone permission was denied. Allow the microphone for this site in your browser settings.",
        "service-not-allowed":
          "This browser blocked speech recognition. Open this address in Chrome or Edge and allow microphone access.",
        network:
          "The browser could not reach its speech recognition service. Check your connection or open this address in a regular Chrome or Edge window.",
        "audio-capture":
          "The browser could not open an input device. Select a working microphone in your system and browser settings.",
        "language-not-supported":
          "The browser does not support this speech language. Try another assistant language or browser.",
        "no-speech":
          Date.now() - startedAt < 1500
            ? "The browser stopped listening during startup. Check your microphone input or try this address in another browser."
            : "No speech was detected. Tap the microphone and try again.",
      };
      setNotice(
        messages[e.error] ??
          "Speech recognition stopped (" +
            e.error +
            "). Tap the microphone to retry.",
      );
      input.current?.focus();
    };
    rec.onend = () => {
      if (spoken.current !== rec) return;
      if (retryOnEnd) {
        retryOnEnd = false;
        startedAt = Date.now();
        try {
          rec.start();
          return;
        } catch {
          setNotice("The microphone could not restart. Tap to try again.");
        }
      }
      finish();
    };
    try {
      rec.start();
      setRecording(true);
    } catch {
      setNotice("Microphone unavailable. Type your command below.");
    }
  }
  function switchMode(next: Mode, session = teamRef.current, force = false) {
    if (next === "team" && !session) return;
    if (!force && next === currentMode.current) return;
    scopeEpoch.current++;
    dataEpoch.current++;
    if (spoken.current) {
      spoken.current.onend = null;
      spoken.current.onresult = null;
      spoken.current.onerror = null;
      spoken.current.abort();
      spoken.current = null;
    }
    window.speechSynthesis?.cancel();
    currentMode.current = next;
    setState(null);
    const chat = restoreConversation(chatScope(next, session));
    setPending(chat.pending);
    setHistory(chat.history);
    setPreview(null);
    setSpeaking(false);
    setRecording(false);
    setText("");
    setReschedule("");
    setFilter("");
    setNotice("");
    setError("");
    setMode(next);
    putPref("mode", next);
  }
  function receivedAccount(session: TeamSession | null, explicit = false) {
    const previous = teamRef.current;
    const oldKey = chatScope("team", previous);
    const newKey = chatScope("team", session);
    const identityChanged = oldKey !== newKey;
    clearOtherTeamChats(newKey);
    teamRef.current = session;
    if (identityChanged) setTeam(session);
    if (explicit && session) {
      switchMode("team", session, true);
      putPref("welcome", "done");
      setWelcome(false);
      setShowAccount(false);
      navigate("dashboard");
    } else if (currentMode.current === "team") {
      if (!session || (previous && identityChanged)) {
        switchMode("personal", null, true);
        navigate("settings");
        setNotice(
          session
            ? "The signed-in supervisor changed. Open the shared workspace to continue."
            : "Signed out of the shared site.",
        );
      } else if (identityChanged) {
        switchMode("team", session, true);
      }
    }
    if (explicit) {
      ++accountEpoch.current;
      try {
        localStorage.setItem("sitesathi-account-change", String(Date.now()));
      } catch {}
    }
  }
  accountObserved.current = (session) => receivedAccount(session);
  const openTeam = () => {
    if (!teamRef.current) return;
    switchMode("team");
    putPref("welcome", "done");
    setWelcome(false);
    setShowAccount(false);
    navigate("dashboard");
  };
  const accountPanel = (
    <Team
      key={chatScope("team", team) || "signed-out"}
      session={team}
      active={mode === "team"}
      available={teamAvailable}
      onOpen={openTeam}
      onChange={(s) => receivedAccount(s, true)}
    />
  );
  function chooseLanguage(value: string) {
    setLanguage(value);
    putPref("language", value);
    document.documentElement.lang = value === "हिन्दी" ? "hi" : "en";
  }
  function makePreview(
    title: string,
    payload: Payload,
    fields: [string, string][],
  ) {
    setPreview({ title, payload, fields });
    setError("");
    setNotice("");
  }
  function reminderForm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      title = String(f.get("title")).trim(),
      dueAt = isoIndia(String(f.get("due")));
    makePreview(
      "Review reminder",
      {
        kind: "reminder",
        id: uuid(),
        title,
        dueAt,
        entity: String(f.get("entity") || ""),
        description: String(f.get("description") || ""),
      },
      [
        ["Reminder", title],
        ["Due", dateLabel(dueAt) + " IST"],
        ["Linked to", String(f.get("entity") || "—")],
        ["Description", String(f.get("description") || "—")],
      ],
    );
  }
  function wageForm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      worker = String(f.get("worker")).trim(),
      amount = Number(f.get("amount")),
      paid = Number(f.get("paid"));
    if (paid > amount) {
      setError("Amount paid cannot exceed wages earned.");
      return;
    }
    makePreview(
      "Review wage record",
      { kind: "wage", id: uuid(), worker, amount, paid },
      [
        ["Worker", worker],
        ["Total wage", rupees(amount)],
        ["Paid", rupees(paid)],
        ["Pending", rupees(amount - paid)],
      ],
    );
  }
  function deliveryForm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = Object.fromEntries(f);
    const expected = Number(data.expected),
      received = Number(data.received),
      damaged = Number(data.damaged);
    if (damaged > received) {
      setError("Damaged quantity cannot exceed received quantity.");
      return;
    }
    makePreview(
      "Review delivery",
      { ...data, kind: "delivery", id: uuid(), expected, received, damaged },
      [
        ["Supplier", String(data.supplier)],
        ["Material", String(data.material) + " · " + data.unit],
        ["Expected", String(expected)],
        ["Received", String(received)],
        ["Damaged", String(damaged)],
        ["Missing", String(Math.max(0, expected - received))],
        ["Excess", String(Math.max(0, received - expected))],
        ["Usable", String(received - damaged)],
        ["Date", String(data.date)],
        ["Delivery slip", String(data.reference || "-")],
        ["Notes", String(data.notes || "—")],
      ],
    );
  }
  const last = history.at(-1);
  const pendingDelivery = pending?.commands.find(
    (c) => c.kind === "delivery",
  ) as Payload | undefined;
  const due =
    state?.reminders.filter(
      (r) => !r.completed && Date.parse(r.dueAt) <= clock,
    ) ?? [];
  const open = state?.reminders.filter((r) => !r.completed) ?? [];
  const workerNames = state
    ? new Set(
        [...state.wages, ...state.attendance, ...state.payments].map((w) =>
          w.worker.trim().normalize("NFC").toLowerCase(),
        ),
      )
    : new Set<string>();
  const totalPending = state
    ? Array.from(workerNames).reduce(
        (total, name) => total + workerBalance(state, name).outstanding,
        0,
      )
    : 0;
  const title = menu.find((m) => m[0] === view)?.[1] || "Settings";
  const previewCard = preview && (
    <section
      ref={reviewRef}
      tabIndex={-1}
      className="panel review"
      aria-label={preview.title}
    >
      <h2>{preview.title}</h2>
      <dl className="facts">
        {preview.fields.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="actions">
        <button
          className="primary"
          disabled={busy}
          onClick={() => void commit(preview)}
        >
          Confirm and save
        </button>
        <button
          className="secondary"
          disabled={busy}
          onClick={() => setPreview(null)}
        >
          Cancel
        </button>
      </div>
    </section>
  );
  const assistant = (
    <section className="assistant" aria-label="Voice assistant">
      <div className="assistant-top">
        <div className="assistant-title">
          <span className="voice-glyph">
            <Icon name="mic" />
          </span>
          <h2>Voice assistant</h2>
        </div>
        <span className="lang-pill">
          <Icon name="globe" size={14} />
          {language}
        </span>
      </div>
      <div className="voice-row">
        <button
          disabled={!state || busy}
          className={"mic " + (recording ? "active" : "")}
          aria-label={recording ? "Stop recording" : "Start recording"}
          onClick={microphone}
        >
          <Icon name="mic" size={28} />
        </button>
        <div>
          <strong>
            {busy
              ? "Saving…"
              : recording
                ? "Listening…"
                : speaking
                  ? "Speaking…"
                  : "Tap to speak"}
          </strong>
          <small>
            {recording
              ? "Tap again to finish"
              : "Record a site update or ask a question"}
          </small>
        </div>
        <Wave />
      </div>
      <form
        className="command"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input
          ref={input}
          aria-label="Voice or typed command"
          placeholder="Or type your site update…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          aria-label="Send command"
          disabled={!state || busy || !text.trim()}
        >
          <Icon name="send" size={19} />
        </button>
      </form>
    </section>
  );
  const transcript = last && (
    <section className="panel transcript" aria-label="Conversation">
      <div className="panelHeading">
        <h2>Conversation</h2>
        <Icon name="history" />
      </div>
      <p className="utterance">
        <b>You</b> {last.text}
      </p>
      <p aria-live="polite">
        <b>SiteSathi</b> {last.reply}
      </p>
      {pending && (
        <section
          aria-label={pendingDelivery ? "Delivery draft" : "Proposed entry"}
          className="draft"
        >
          <h3>{pendingDelivery ? "Delivery draft" : "Proposed entry"}</h3>
          {pending.commands.map((cmd, i) => (
            <dl key={i} className="facts">
              {draftFields(cmd as Payload).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          ))}
          <p className="muted">Speak or type a correction before saving.</p>
          <div className="actions">
            {pending.ready && (
              <button
                disabled={busy}
                className="primary"
                onClick={() =>
                  void send(
                    language === "English"
                      ? "Confirm"
                      : language === "हिन्दी"
                        ? "हाँ"
                        : "Haan",
                  )
                }
              >
                {pendingDelivery ? "Save delivery" : "Confirm and save"}
              </button>
            )}
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setPending(null);
                setHistory((h) => [
                  ...h,
                  { text: "Cancel", reply: "Draft cancelled." },
                ]);
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
      {history.length > 1 && (
        <details>
          <summary>Earlier messages</summary>
          {history.slice(0, -1).map((h, i) => (
            <div key={i}>
              <p>
                <b>You</b> {h.text}
              </p>
              <p>
                <b>SiteSathi</b> {h.reply}
              </p>
            </div>
          ))}
        </details>
      )}
    </section>
  );
  function deliveries(limit?: number) {
    const records = state?.deliveries
      .filter((r) =>
        [r.supplier, r.material]
          .join(" ")
          .toLowerCase()
          .includes(filter.toLowerCase()),
      )
      .slice(0, limit);
    return (
      <div className="register">
        {records?.length ? (
          records.map((d) => (
            <details key={d.id}>
              <summary>
                <span className="tile-icon">
                  <Icon name="box" />
                </span>
                <span className="grow">
                  <strong>{d.supplier}</strong>
                  <small>
                    {d.material || "Material"} · {d.date || "Delivery"}
                  </small>
                </span>
                <span className="quantity">
                  {d.received} {d.unit || "bags"}
                </span>
                <Icon name="chevron" size={15} />
              </summary>
              <dl className="facts">
                {[
                  ["Expected", d.expected],
                  ["Received", d.received],
                  ["Damaged", d.damaged],
                  ["Missing", Math.max(0, d.expected - d.received)],
                  ["Excess", Math.max(0, d.received - d.expected)],
                  ["Usable", d.received - d.damaged],
                  ["Delivery slip", d.reference || "-"],
                  ["Notes", d.notes || "—"],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </details>
          ))
        ) : (
          <div className="empty">
            <span className="tile-icon">
              <Icon name="box" />
            </span>
            <div>
              <strong>
                {filter ? "No matching deliveries" : "No deliveries yet"}
              </strong>
              <small>
                {filter
                  ? "Try a different supplier or material."
                  : "Record your first delivery using the assistant or Inventory."}
              </small>
            </div>
          </div>
        )}
      </div>
    );
  }
  const languageSelect = (
    <label className="field">
      Assistant language
      <select value={language} onChange={(e) => chooseLanguage(e.target.value)}>
        {langs.map((l) => (
          <option key={l}>{l}</option>
        ))}
      </select>
    </label>
  );
  if (welcome)
    return (
      <main className="onboarding">
        <section className="welcome-art">
          <Brand />
          <div>
            <div className="stripe" />
            <h1>
              Your Site,
              <br />
              Your Voice,
              <br />
              <em>Your Companion.</em>
            </h1>
          </div>
          <Skyline />
        </section>
        <section className="welcome-content">
          <span className="welcome-icon">
            <Icon name="mic" size={31} />
          </span>
          <h2>Welcome to SiteSathi</h2>
          <p>
            Keep deliveries, wages and reminders together. Speak naturally or
            type a site update.
          </p>
          {languageSelect}
          <button
            className="primary enter"
            onClick={() => {
              putPref("welcome", "done");
              setWelcome(false);
            }}
          >
            Open dashboard <Icon name="arrow" />
          </button>
          <button
            className="link accountAccess"
            aria-expanded={showAccount}
            onClick={() => setShowAccount((v) => !v)}
          >
            Supervisor sign-in
          </button>
          {showAccount && accountPanel}
        </section>
      </main>
    );
  return (
    <div className="shell">
      <a href="#content" className="skip">
        Skip to content
      </a>
      <aside className={"sidebar " + (drawer ? "open" : "")}>
        <Brand />
        <nav aria-label="Main navigation">
          {menu.map(([id, label, icon]) => (
            <button
              key={id}
              className={view === id ? "selected" : ""}
              aria-current={view === id ? "page" : undefined}
              onClick={() => navigate(id)}
            >
              <Icon name={icon} />
              {label}
            </button>
          ))}
        </nav>
        <div className="sideFoot">
          <button
            className={view === "settings" ? "selected" : ""}
            onClick={() => navigate("settings")}
          >
            <Icon name="settings" />
            Settings
          </button>
          <div className="workspace">
            <span className="avatar">
              <Icon name="helmet" />
            </span>
            <div>
              <strong>
                {mode === "team"
                  ? team?.site.name || "Shared site"
                  : mode === "demo"
                    ? "Demo workspace"
                    : "My workspace"}
              </strong>
              <small>
                {mode === "team"
                  ? team?.user.name || "Supervisor"
                  : "Site supervisor"}
              </small>
            </div>
          </div>
        </div>
      </aside>
      {drawer && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        />
      )}
      <div className="body" inert={drawer}>
        <header className="topbar">
          <button
            className="mobileMenu"
            ref={menuButton}
            aria-expanded={drawer}
            aria-label="Open navigation"
            onClick={() => setDrawer(true)}
          >
            <Icon name="menu" />
          </button>
          {canGoBack && (
            <button
              className="screen-back"
              aria-label="Go back one screen"
              onClick={() => window.history.back()}
            >
              &#8592; Back
            </button>
          )}
          <span>Workspace</span>
          <Icon name="chevron" size={13} />
          <strong>{title}</strong>
          <span className="topDate">
            <Icon name="calendar" size={16} />
            {new Intl.DateTimeFormat("en-IN", {
              weekday: "short",
              day: "numeric",
              month: "short",
              year: "numeric",
              timeZone: "Asia/Kolkata",
            }).format(clock)}
          </span>
        </header>
        <main id="content">
          <div className="pageTitle">
            <div>
              <div className="eyeline">
                <span />
                {mode === "team"
                  ? team?.site.name || "Shared site"
                  : mode === "demo"
                    ? "Demo workspace"
                    : "Site workspace"}
              </div>
              <h1>{view === "dashboard" ? "Site overview" : title}</h1>
            </div>
            {view === "dashboard" && (
              <button
                className="secondary report"
                onClick={() => navigate("reports")}
              >
                <Icon name="chart" size={16} />
                View reports
              </button>
            )}
          </div>
          {error && (
            <div role="alert" className="alert">
              {error}{" "}
              {!state && (
                <button
                  onClick={() => {
                    refreshAccount.current();
                    setReload((n) => n + 1);
                  }}
                >
                  Retry
                </button>
              )}
            </div>
          )}
          {notice && (
            <div role="status" className="notice">
              {notice}
            </div>
          )}
          {view !== "reminders" && due.length > 0 && (
            <button className="overdue" onClick={() => navigate("reminders")}>
              <Icon name="bell" size={16} />
              {due.length} overdue reminder{due.length === 1 ? "" : "s"}
              <Icon name="arrow" size={16} />
            </button>
          )}
          {view === "dashboard" && (
            <>
              {assistant}
              {transcript}
              <div className="summaryGrid">
                {[
                  [
                    "Inventory",
                    "box",
                    String(state?.deliveries.length ?? 0),
                    "Deliveries recorded",
                    "inventory",
                  ],
                  [
                    "Labour",
                    "users",
                    rupees(totalPending),
                    "Pending wages",
                    "labour",
                  ],
                  [
                    "Reminders",
                    "bell",
                    String(open.length),
                    "Open reminders",
                    "reminders",
                  ],
                ].map(([k, i, n, caption, v]) => (
                  <button
                    className="metric"
                    key={k}
                    onClick={() => navigate(v as View)}
                  >
                    <span className={"metricIcon " + i}>
                      <Icon name={i} />
                    </span>
                    <span className="metricName">{k}</span>
                    <Icon name="chevron" size={14} />
                    <strong>{n}</strong>
                    <small>{caption}</small>
                  </button>
                ))}
              </div>
              <section className="panel">
                <div className="panelHeading">
                  <h2>Recent deliveries</h2>
                  <button
                    className="link"
                    onClick={() => navigate("inventory")}
                  >
                    View inventory <Icon name="arrow" size={15} />
                  </button>
                </div>
                {deliveries(3)}
              </section>
            </>
          )}
          {view === "inventory" && (
            <>
              <section className="panel">
                <div className="panelHeading">
                  <h2>Delivery register</h2>
                </div>
                <label className="field">
                  Search deliveries
                  <input
                    type="search"
                    placeholder="Supplier or material"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </label>
                {deliveries()}
              </section>
              <section className="panel">
                <h2>Add delivery</h2>
                <form onSubmit={deliveryForm} className="fields">
                  <FormField name="supplier" label="Supplier" />
                  <FormField name="material" label="Material" />
                  <FormField name="unit" label="Unit" value="bags" />
                  <FormField name="expected" label="Expected" type="number" />
                  <FormField name="received" label="Received" type="number" />
                  <FormField
                    name="damaged"
                    label="Damaged"
                    value="0"
                    type="number"
                  />
                  <FormField
                    name="date"
                    label="Delivery date"
                    value={localIndia(new Date().toISOString()).slice(0, 10)}
                    type="date"
                  />
                  <FormField name="reference" label="Delivery slip number" required={false}/>
                  <FormField name="notes" label="Notes" required={false} />
                  <button className="primary" disabled={!state || busy}>
                    Review delivery
                  </button>
                </form>
              </section>
            </>
          )}
          {view === "reminders" && (
            <>
              <section className="panel">
                <h2>Reminder register</h2>
                {state?.reminders.length ? (
                  state.reminders.map((r) => (
                    <article className="remRow" key={r.id}>
                      <span className="tile-icon">
                        <Icon name="bell" />
                      </span>
                      <div className="grow">
                        <strong>{r.title}</strong>
                        <small>
                          {dateLabel(r.dueAt)} IST ·{" "}
                          {r.completed
                            ? "Completed"
                            : Date.parse(r.dueAt) <= clock
                              ? "Overdue"
                              : "Scheduled"}
                        </small>
                        {r.description && <small>{r.description}</small>}
                        {r.entity && <small>{r.entity}</small>}
                      </div>
                      {!r.completed && (
                        <div className="actions">
                          <button
                            className="secondary"
                            aria-label={"Reschedule " + r.title}
                            onClick={() => setReschedule(r.id)}
                          >
                            Reschedule
                          </button>
                          <button
                            className="secondary"
                            onClick={() =>
                              makePreview(
                                "Complete reminder",
                                {
                                  kind: "complete",
                                  id: r.id,
                                  requestId: uuid(),
                                },
                                [
                                  ["Reminder", r.title],
                                  ["Status", "Completed"],
                                ],
                              )
                            }
                          >
                            Complete
                          </button>
                        </div>
                      )}
                      {reschedule === r.id && (
                        <form
                          className="inlineForm"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const dueAt = isoIndia(
                              String(new FormData(e.currentTarget).get("due")),
                            );
                            makePreview(
                              "Review reschedule",
                              {
                                kind: "reschedule",
                                id: r.id,
                                requestId: uuid(),
                                dueAt,
                              },
                              [
                                ["Reminder", r.title],
                                ["New due date", dateLabel(dueAt) + " IST"],
                              ],
                            );
                          }}
                        >
                          <FormField
                            name="due"
                            label="New due date and time"
                            type="datetime-local"
                            value={localIndia(r.dueAt)}
                          />
                          <button className="primary">Review change</button>
                        </form>
                      )}
                    </article>
                  ))
                ) : (
                  <p className="muted">No reminders yet.</p>
                )}
              </section>
              <section className="panel">
                <h2>Add reminder</h2>
                <form
                  aria-label="Add reminder"
                  className="fields"
                  onSubmit={reminderForm}
                >
                  <FormField name="title" label="Reminder title" />
                  <FormField
                    name="due"
                    label="Due date and time"
                    type="datetime-local"
                  />
                  <FormField
                    name="description"
                    label="Description"
                    required={false}
                  />
                  <FormField
                    name="entity"
                    label="Linked supplier or worker"
                    required={false}
                  />
                  <small>Times are in India Standard Time.</small>
                  <button className="primary" disabled={busy || !state}>
                    Save reminder
                  </button>
                </form>
              </section>
            </>
          )}
          {view === "labour" && (
            <section className="panel">
              <h2>Add wage record</h2>
              <form
                aria-label="Add wage record"
                className="fields"
                onSubmit={wageForm}
              >
                <FormField name="worker" label="Worker name" />
                <FormField name="amount" label="Total wage (₹)" type="number" />
                <FormField
                  name="paid"
                  label="Already paid (₹)"
                  type="number"
                  value="0"
                />
                <button className="primary" disabled={busy || !state}>
                  Save wage
                </button>
              </form>
            </section>
          )}
          {view === "settings" && (
            <section className="panel settings">
              <h2>Appearance</h2>
              <label className="field">
                Theme
                <select
                  value={appearance}
                  onChange={(e) => changeAppearance(e.target.value)}
                >
                  <option value="system">Use device setting</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              <h2>Assistant preferences</h2>
              {languageSelect}
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={sound}
                  onChange={(e) => {
                    setSound(e.target.checked);
                    putPref("sound", e.target.checked ? "on" : "off");
                    if (!e.target.checked) window.speechSynthesis?.cancel();
                  }}
                />
                Speak replies aloud
              </label>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={alerts}
                  onChange={async (e) => {
                    const next = e.target.checked;
                    if (
                      next &&
                      (typeof Notification === "undefined" ||
                        (await Notification.requestPermission()) !== "granted")
                    ) {
                      setNotice(
                        "Browser notifications are unavailable. Due reminders appear on your dashboard.",
                      );
                      return;
                    }
                    setAlerts(next);
                    putPref("alerts", next ? "on" : "off");
                  }}
                />
                Browser reminder alerts while open
              </label>
              <hr />
              {accountPanel}
              <hr />
              <h2>Workspace</h2>
              <label className="field">
                Active workspace
                <select
                  value={mode}
                  disabled={busy}
                  onChange={(e) => switchMode(e.target.value as Mode)}
                >
                  <option value="personal">Personal workspace</option>
                  <option value="demo">Demo workspace</option>
                  {team && (
                    <option value="team">Shared site · {team.site.name}</option>
                  )}
                </select>
              </label>
              {mode === "demo" && (
                <div className="actions">
                  <button
                    className="secondary"
                    onClick={() =>
                      makePreview(
                        "Load demo data",
                        { kind: "seedDemo", id: uuid() },
                        [
                          ["Workspace", "Demo"],
                          ["Action", "Load sample site records"],
                        ],
                      )
                    }
                  >
                    Load demo data
                  </button>
                  <button
                    className="secondary"
                    onClick={() =>
                      makePreview(
                        "Reset demo workspace",
                        { kind: "resetDemo", id: uuid() },
                        [
                          ["Workspace", "Demo"],
                          ["Action", "Clear the demo workspace"],
                        ],
                      )
                    }
                  >
                    Reset demo data
                  </button>
                </div>
              )}
            </section>
          )}
          {previewCard}
          {state && view !== "reminders" && view !== "settings" && (
            <Operations
              key={scope + view}
              section={view}
              state={state}
              onSave={post}
            />
          )}
          {!state && !error && <p role="status">Loading workspace…</p>}
        </main>
      </div>
    </div>
  );
}
