import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { DealTermsForm } from "../components/DealTermsForm";
import { Header } from "../components/Header";
import { startDeal } from "../features/deals/api";
import { addPerson, usePeople } from "../features/people/api";
import { useSettings } from "../features/settings";
import { Segmented } from "../components/Segmented";

export function NewDealPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const people = usePeople();
  const settings = useSettings();
  const [personId, setPersonId] = useState<number | null>(
    params.has("person") ? Number(params.get("person")) : null,
  );
  const [newName, setNewName] = useState("");
  const [iLend, setILend] = useState(false);
  const [error, setError] = useState("");

  if (!people || !settings) return null;

  return (
    <div className="app">
      <Header title="New offer" back />
      <main className="app-main">
        <section className="card">
          <div className="field">
            <label>With</label>
            {people.length > 0 && (
              <div className="chip-list">
                {people.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    className={`chip ${personId === p.id ? "active" : ""}`}
                    onClick={() => {
                      setPersonId(p.id!);
                      setNewName("");
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
            <input
              aria-label="Someone new"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                setPersonId(null);
              }}
              placeholder={people.length > 0 ? "Or someone new" : "Their name"}
            />
          </div>
          <div className="field">
            <label>Who's lending?</label>
            <Segmented
              label="Who's lending"
              value={iLend ? "me" : "them"}
              options={[
                { value: "them", label: "They lend me" },
                { value: "me", label: "I lend them" },
              ]}
              onChange={(lender) => setILend(lender === "me")}
            />
          </div>
          {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}
          <DealTermsForm
            initial={{
              amountCents: 0,
              currency: settings.defaultCurrency,
              interestType: "none",
            }}
            submitLabel="Make the offer"
            onSubmit={async (terms, note) => {
              if (personId === null && !newName.trim()) {
                setError("Pick who this is with.");
                window.scrollTo({ top: 0 });
                return;
              }
              const id = await startDeal({
                personId: personId ?? (await addPerson(newName)),
                iLend,
                terms,
                note,
              });
              navigate(`/deal/${id}?send=1`, { replace: true });
            }}
          />
        </section>
        <p className="hint">Nothing goes on either tab until you both agree.</p>
      </main>
    </div>
  );
}
