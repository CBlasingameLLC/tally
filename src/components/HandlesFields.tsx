import type { PayHandles } from "../db/models";
import { normalizeContact, normalizeHandle } from "../lib/payLinks";

export interface HandlesDraft {
  venmo: string;
  cashtag: string;
  phone: string;
  zelle: string;
}

export function toHandlesDraft(handles: PayHandles | undefined): HandlesDraft {
  return {
    venmo: handles?.venmo ?? "",
    cashtag: handles?.cashtag ?? "",
    phone: handles?.phone ?? "",
    zelle: handles?.zelle ?? "",
  };
}

/** Clean up what was typed, or say what's wrong with it. */
export function parseHandlesDraft(
  draft: HandlesDraft,
): { handles: PayHandles } | { error: string } {
  const handles: PayHandles = {};
  if (draft.venmo.trim()) {
    handles.venmo = normalizeHandle(draft.venmo);
    if (!handles.venmo) return { error: "That Venmo username doesn't look right." };
  }
  if (draft.cashtag.trim()) {
    handles.cashtag = normalizeHandle(draft.cashtag);
    if (!handles.cashtag) return { error: "That $cashtag doesn't look right." };
  }
  if (draft.phone.trim()) {
    handles.phone = normalizeContact(draft.phone);
    if (!handles.phone || handles.phone.includes("@")) {
      return { error: "That phone number doesn't look right." };
    }
  }
  if (draft.zelle.trim()) {
    handles.zelle = normalizeContact(draft.zelle);
    if (!handles.zelle) return { error: "Zelle needs a phone number or email." };
  }
  return { handles };
}

/** Where someone can be paid: usernames and contact details, nothing more. */
export function HandlesFields({
  draft,
  onChange,
}: {
  draft: HandlesDraft;
  onChange: (draft: HandlesDraft) => void;
}) {
  const field = (
    key: keyof HandlesDraft,
    label: string,
    placeholder: string,
    type: "text" | "tel" = "text",
  ) => (
    <div className="field">
      <label htmlFor={`handle-${key}`}>{label}</label>
      <input
        id={`handle-${key}`}
        type={type}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={placeholder}
        value={draft[key]}
        onChange={(e) => onChange({ ...draft, [key]: e.target.value })}
      />
    </div>
  );
  return (
    <>
      <div className="field-row">
        {field("venmo", "Venmo", "@username")}
        {field("cashtag", "Cash App", "$cashtag")}
      </div>
      <div className="field-row">
        {field("phone", "Phone", "512 555 0100", "tel")}
        {field("zelle", "Zelle, if different", "phone or email")}
      </div>
    </>
  );
}
