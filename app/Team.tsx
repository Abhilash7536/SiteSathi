import { useRef, useState, type FormEvent } from "react";

export type TeamSession = {
  user: { name: string; username: string; role: "owner" | "member" };
  site: { name: string };
};

type Action = "login" | "create" | "join";
type Props = {
  session: TeamSession | null;
  active: boolean;
  available: boolean;
  onChange: (session: TeamSession | null) => void;
  onOpen: () => void;
};

export default function Team({
  session,
  active,
  available,
  onChange,
  onOpen,
}: Props) {
  const [action, setAction] = useState<Action>("login");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [invitation, setInvitation] = useState<{
    code: string;
    expiresAt: string;
  } | null>(null);
  const requestLock = useRef(false);
  async function submit(
    payload: Record<string, string>,
    form?: HTMLFormElement,
  ) {
    if (requestLock.current) return;
    requestLock.current = true;
    setWorking(true);
    setError("");
    try {
      const response = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to complete this request.");
      if (payload.action === "invite") {
        setInvitation({ code: data.invite, expiresAt: data.expiresAt });
        return;
      }
      form?.reset();
      setInvitation(null);
      onChange(data.user ? { user: data.user, site: data.site } : null);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not reach your site. Please try again.",
      );
    } finally {
      requestLock.current = false;
      setWorking(false);
    }
  }
  function accountSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const credentials = Object.fromEntries(new FormData(form)) as Record<
      string,
      string
    >;
    void submit({ action, ...credentials }, form);
  }
  return (
    <section className="teamAccount" aria-label="Shared site account">
      <h2>Shared site</h2>
      {session ? (
        <>
          <p>
            <strong>{session.site.name}</strong>
            <br />
            {session.user.name} · @{session.user.username} ·{" "}
            {session.user.role === "owner" ? "Site owner" : "Supervisor"}
          </p>
          <div className="actions">
            {!active && (
              <button className="primary" type="button" onClick={onOpen}>
                Open shared workspace
              </button>
            )}
            {session.user.role === "owner" && (
              <button
                className="secondary"
                type="button"
                disabled={working}
                onClick={() => void submit({ action: "invite" })}
              >
                Generate invitation code
              </button>
            )}
            <button
              className="secondary"
              type="button"
              disabled={working}
              onClick={() => void submit({ action: "logout" })}
            >
              Sign out
            </button>
          </div>
          {invitation && (
            <div className="inviteBox" role="status">
              <label>
                Invitation code
                <output aria-label="Invitation code">{invitation.code}</output>
              </label>
              <small>
                Share this single-use code with a supervisor. Expires{" "}
                {new Date(invitation.expiresAt).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST.
              </small>
            </div>
          )}
        </>
      ) : available ? (
        <>
          <p>Sign in to work in the same register as your site team.</p>
          <div className="accountModes" aria-label="Account options">
            {(
              [
                ["login", "Sign in"],
                ["create", "Create site"],
                ["join", "Join site"],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                disabled={working}
                aria-pressed={action === key}
                onClick={() => {
                  setAction(key);
                  setError("");
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <form
            aria-label="Supervisor account"
            className="accountFields"
            key={action}
            onSubmit={accountSubmit}
          >
            {action === "create" && (
              <label className="field">
                Site name
                <input
                  name="siteName"
                  maxLength={100}
                  required
                  autoComplete="organization"
                />
              </label>
            )}
            {action === "join" && (
              <label className="field">
                Invitation code
                <input
                  name="invite"
                  required
                  autoCapitalize="off"
                  spellCheck={false}
                />
              </label>
            )}
            {action !== "login" && (
              <label className="field">
                Your name
                <input
                  name="name"
                  maxLength={100}
                  required
                  autoComplete="name"
                />
              </label>
            )}
            <label className="field">
              Username
              <input
                name="username"
                required
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={40}
                minLength={3}
              />
            </label>
            <label className="field">
              Password
              <input
                name="password"
                type="password"
                required
                minLength={action === "login" ? 1 : 10}
                maxLength={128}
                autoComplete={
                  action === "login" ? "current-password" : "new-password"
                }
              />
            </label>
            {action !== "login" && (
              <small>
                Usernames use letters, numbers, periods, hyphens or underscores.
                Choose a password of at least 10 characters.
              </small>
            )}
            <button className="primary" disabled={working}>
              {action === "create"
                ? "Create shared site"
                : action === "join"
                  ? "Join shared site"
                  : "Sign in to site"}
            </button>
          </form>
        </>
      ) : (
        <p>Supervisor accounts are unavailable on this deployment.</p>
      )}
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
    </section>
  );
}
