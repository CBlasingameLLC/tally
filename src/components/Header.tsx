import { useEffect, useRef, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { nativeExtras } from "../lib/platform";
import { Icon } from "./Icon";
import { noteBackTap } from "./Pages";

interface HeaderProps {
  title: string;
  back?: boolean;
  right?: ReactNode;
}

export function Header({ title, back, right }: HeaderProps) {
  const navigate = useNavigate();
  const ref = useRef<HTMLElement>(null);
  // Every render: the page's color can change under the same header.
  useEffect(() => {
    if (ref.current) nativeExtras()?.matchStatusBar(ref.current);
  });
  return (
    <header className="app-header" ref={ref}>
      {back && (
        <button
          className="btn icon"
          aria-label="Back"
          onClick={() => {
            noteBackTap();
            navigate(-1);
          }}
        >
          <Icon name="back" />
        </button>
      )}
      <h1>{title}</h1>
      {right}
    </header>
  );
}
