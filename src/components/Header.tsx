import { useNavigate } from "react-router-dom";
import type { ReactNode } from "react";

interface HeaderProps {
  title: string;
  back?: boolean;
  right?: ReactNode;
}

export function Header({ title, back, right }: HeaderProps) {
  const navigate = useNavigate();
  return (
    <header className="app-header">
      {back && (
        <button
          className="btn ghost"
          aria-label="Back"
          onClick={() => navigate(-1)}
        >
          ‹ Back
        </button>
      )}
      <h1>{title}</h1>
      {right}
    </header>
  );
}
