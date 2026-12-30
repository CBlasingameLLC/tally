import { Link } from "react-router-dom";
import { BalanceChart } from "../components/BalanceChart";
import { Header } from "../components/Header";
import { Icon } from "../components/Icon";
import { StatGrid } from "../components/StatGrid";
import { useHallOfFame, useOverallStats } from "../features/stats";
import { useUnlock } from "../features/unlock";
import { UNLOCK_NAME } from "../lib/brand";
import { formatMoney } from "../lib/format";

type Fact = NonNullable<ReturnType<typeof useHallOfFame>>[number];

const days = (n: number) => (n === 0 ? "Same day" : `${n} day${n === 1 ? "" : "s"}`);

/** What a fact is called, its number, and the fine print. */
function describe(fact: Fact): [title: string, value: string, detail: string] {
  const { name, currency } = fact;
  const first = name.split(/\s+/)[0];
  const about = (what?: string) => (what ? `${first}, ${what}` : first);
  switch (fact.kind) {
    case "biggestTab":
      return [
        "Biggest tab",
        formatMoney(fact.cents, currency),
        `${about(fact.description)}${fact.iOwe ? " (that one's on you)" : ""}`,
      ];
    case "fastestPayer":
      return ["Quickest to pay up", days(fact.days), `${name}, on average`];
    case "longestTab":
      return ["Oldest open tab", days(fact.days), about(fact.description)];
    case "bestHaggle":
      return ["Best haggle", formatMoney(fact.cents, currency), `With ${about(fact.description)}`];
    case "softSpot":
      return ["Soft spot", formatMoney(fact.cents, currency), `Forgiven for ${name}`];
    case "regular":
      return ["Your regular", `${fact.tabs} tabs`, name];
  }
}

export function StatsPage() {
  const stats = useOverallStats();
  const facts = useHallOfFame();
  const { owned } = useUnlock();

  return (
    <div className="app">
      <Header title="Lifetime stats" back />
      <main className="app-main">
        {stats && (
          <section className="card">
            <StatGrid totals={stats.totals} currency={stats.currency} />
            {owned && (
              <div style={{ marginTop: 14 }}>
                <BalanceChart points={stats.history} currency={stats.currency} />
              </div>
            )}
            {stats.hasExcludedCurrency && (
              <p className="muted" style={{ fontSize: "0.8rem", marginTop: 8 }}>
                Shows activity in {stats.currency} only — foreign-currency debts are on the
                ledger but not included here yet.
              </p>
            )}
          </section>
        )}

        {owned && facts && facts.length > 0 && (
          <>
            <div className="section-title">Hall of fame</div>
            <div className="fame">
              {facts.map((fact) => {
                const [title, value, detail] = describe(fact);
                return (
                  <div key={fact.kind}>
                    <span>{title}</span>
                    <b>{value}</b>
                    <span>{detail}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {!owned && (
          <Link className="row" to="/unlock">
            <span className="avatar">
              <Icon name="trophy" size={22} />
            </span>
            <span className="grow">
              <span className="title">Hall of fame and the long chart</span>
              <br />
              <span className="meta">
                Who pays fastest, your best haggle, and more, in {UNLOCK_NAME}
              </span>
            </span>
          </Link>
        )}
      </main>
    </div>
  );
}
