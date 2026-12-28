import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { api, ApiError, signIn, type Session } from "./api";
import {
  adoptJournals,
  onSignOut,
  readSnapshot,
  type Snapshot,
} from "./offline";
import { useStable } from "./hooks";
import { Workspace } from "./Workspace";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [saved, setSaved] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState("");
  const load = useStable(async (snapshot: Snapshot | null) => {
    try {
      setSession(await api<Session>("/session"));
      setError("");
    } catch (err) {
      // With notes on the device the workspace is already open, and reports
      // connection and sign-in problems itself.
      if (snapshot) return;
      if (err instanceof ApiError && err.status === 401)
        setExpired(err.message);
      else
        setError(err instanceof ApiError ? err.message : "Unable to connect.");
    }
  });
  useEffect(() => {
    void (async () => {
      await adoptJournals();
      const snapshot = await readSnapshot();
      if (snapshot) {
        setSaved(snapshot);
        setSession(snapshot.session);
      }
      await load(snapshot);
    })();
    return onSignOut(() => setExpired("You signed out in another tab."));
  }, [load]);
  if (expired)
    return (
      <div className="app-loading">
        <img src="/icon.png" alt="Notes" />
        <p>{expired}</p>
        <button className="text-button" onClick={signIn}>
          Sign in again
        </button>
      </div>
    );
  if (!session)
    return (
      <div className="app-loading">
        <img src="/icon.png" alt="Notes" />
        {error ? (
          <>
            <p>{error}</p>
            <button className="text-button" onClick={() => void load(null)}>
              Try again
            </button>
          </>
        ) : (
          <LoaderCircle className="spin" size={20} />
        )}
      </div>
    );
  return <Workspace session={session} saved={saved} onExpired={setExpired} />;
}
