import { Header } from "../components/Header";
import { StatGrid } from "../components/StatGrid";
import { BalanceChart } from "../components/BalanceChart";
import { useOverallStats } from "../features/stats";

export function StatsPage() {
  const stats = useOverallStats();

  return (
    <div className="app">
      <Header title="Lifetime stats" back />
      <main className="app-main">
        {stats && (
          <section className="card">
            <StatGrid totals={stats.totals} currency={stats.currency} />
            <div style={{ marginTop: 14 }}>
              <BalanceChart points={stats.history} currency={stats.currency} />
            </div>
            {stats.hasExcludedCurrency && (
              <p className="muted" style={{ fontSize: "0.8rem", marginTop: 8 }}>
                Shows activity in {stats.currency} only — foreign-currency debts are on the
                ledger but not included here yet.
              </p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
