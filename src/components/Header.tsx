import { useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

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
        <button className="btn icon" aria-label="Back" onClick={() => navigate(-1)}>
          <Icon name="back" />
        </button>
      )}
      <h1>{title}</h1>
      {right}
    </header>
  );
}
