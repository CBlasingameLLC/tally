import { useEffect, useState } from "react";
import { motionOk } from "../lib/feel";

/** A number whose digits roll over when it changes, like a gas pump's. Plain
 *  text the rest of the time. */
export function Roll({ text }: { text: string }) {
  const [shown, setShown] = useState({ text, was: "" });
  if (shown.text !== text) {
    const rolls = /\d/.test(shown.text) && /\d/.test(text) && motionOk();
    setShown({ text, was: rolls ? shown.text : "" });
  }
  const { was } = shown;
  useEffect(() => {
    if (!was) return;
    const done = setTimeout(() => setShown({ text, was: "" }), 480);
    return () => clearTimeout(done);
  }, [text, was]);

  if (!was) return <>{text}</>;
  return (
    <span className="roll" aria-label={text}>
      {[...text].map((char, i) => {
        // Lined up from the right, the way digits are.
        const before = was[was.length - text.length + i];
        return (
          <span
            key={i}
            className={char === before ? "" : "rolls"}
            style={{ animationDelay: `${(text.length - 1 - i) * 22}ms` }}
          >
            {char}
          </span>
        );
      })}
    </span>
  );
}
