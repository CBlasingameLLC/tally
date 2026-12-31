import { useState } from "react";
import { saveMyName } from "../features/identity";

/** Asked once, before the first thing I send. */
export function NameForm() {
  const [name, setName] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) void saveMyName(name);
      }}
    >
      <div className="field">
        <label htmlFor="my-name">Your name</label>
        <input
          id="my-name"
          autoFocus
          autoComplete="given-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <p className="hint" style={{ marginBottom: 14 }}>
        It goes on what you send, so they know who it's from. There's no account.
      </p>
      <button className="btn primary block" disabled={!name.trim()}>
        Continue
      </button>
    </form>
  );
}
