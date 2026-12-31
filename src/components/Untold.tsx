import { useState } from "react";
import { goesByItself, useOutgoing } from "../features/courier";
import { deleteDeal, undoDeal } from "../features/deals/api";
import { untoldKey, useUntold, type Untold } from "../features/untold";
import { currentTerms } from "../lib/deal";
import { formatMoneyBrief } from "../lib/format";
import { firstName } from "../lib/who";
import { CloseSheet, DealSheet, PaymentSheet } from "./TellSheets";

/** What I did, what they still think, and how to take it back if I can. */
function describe(item: Untold): { what: string; undo?: { label: string; run: () => void } } {
  if (item.kind === "payment") {
    const amount = formatMoneyBrief(item.payment.amountCents, item.debt.currency);
    return {
      what:
        item.debt.direction === "iOwe"
          ? `You said you paid ${amount}. It comes off your tab once they say they got it.`
          : `You got their ${amount}, but it's still on the tab on their phone.`,
    };
  }
  if (item.kind === "close") {
    return {
      what: `You ${item.debt.status === "forgiven" ? "forgave" : "called it even on"} ${
        item.debt.description || "their tab"
      }, but it's still on their phone.`,
    };
  }
  const { deal, canUndo } = item;
  const terms = currentTerms(deal);
  const amount = formatMoneyBrief(terms.amountCents, terms.currency);
  const undo = canUndo ? { label: "Undo", run: () => void undoDeal(deal.id!) } : undefined;
  if (deal.status === "agreed") {
    return {
      what: `You shook on it, but their phone still says it's waiting on you. The ${amount} is only on your side.`,
      undo,
    };
  }
  if (deal.status === "declined") {
    return { what: `You walked away from ${amount}, but their phone still says it's waiting on you.`, undo };
  }
  if (deal.rounds.length > 1) {
    return { what: `You countered with ${amount}, but their phone still says it's waiting on you.`, undo };
  }
  return {
    what: `Your ${deal.iLend ? "offer" : "ask"} for ${amount} hasn't gone out, so only you can see it.`,
    undo: { label: "Scrap it", run: () => void deleteDeal(deal.id!) },
  };
}

/** The home screen's reminder that somebody's been left hanging. */
export function UntoldSection() {
  const { failed } = useOutgoing();
  // Connected friends hear about it without being told (features/courier.ts).
  const items = useUntold()?.filter((i) => !goesByItself(i) || failed.has(untoldKey(i)));
  const [telling, setTelling] = useState<Untold>();
  if (!items || (items.length === 0 && !telling)) return null;
  const close = () => setTelling(undefined);
  return (
    <>
      {items.length > 0 && <div className="section-title">Not sent yet</div>}
      {items.map((item) => {
        const { what, undo } = describe(item);
        const name = firstName(item.person.name);
        return (
          <section className="untold" key={untoldKey(item)}>
            <h2>{name} doesn't know yet</h2>
            <p>{what}</p>
            <div className="btn-row">
              <button className="btn ink" onClick={() => setTelling(item)}>
                Tell {name}
              </button>
              {undo && (
                <button className="btn paper" data-feel="trash" onClick={undo.run}>
                  {undo.label}
                </button>
              )}
            </div>
          </section>
        );
      })}
      {telling?.kind === "deal" && (
        <DealSheet deal={telling.deal} person={telling.person} onClose={close} />
      )}
      {telling?.kind === "payment" && (
        <PaymentSheet
          debt={telling.debt}
          payment={telling.payment}
          person={telling.person}
          onClose={close}
        />
      )}
      {telling?.kind === "close" && (
        <CloseSheet debt={telling.debt} person={telling.person} onClose={close} />
      )}
    </>
  );
}
