import { useState } from "react";
import { Header } from "../components/Header";
import { useSettings, updateSettings } from "../features/settings";
import { APP_NAME } from "../lib/brand";
import { CURRENCIES } from "../lib/currency";
import { convert, fetchRate, formatRateAge } from "../lib/currency";
import { formatMoney, parseMoneyToCents } from "../lib/format";

export function CurrencyPage() {
  const settings = useSettings();
  const [amount, setAmount] = useState("100");
  const [from, setFrom] = useState(settings?.defaultCurrency ?? "USD");
  const [to, setTo] = useState(() =>
    (settings?.defaultCurrency ?? "USD") === "EUR" ? "USD" : "EUR",
  );
  const [manualRate, setManualRate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const cache = settings?.fxCache;
  const effectiveRate =
    cache && cache.base === from && cache.quote === to
      ? cache.rate
      : cache && cache.base === to && cache.quote === from
        ? 1 / cache.rate
        : null;
  const amountCents = parseMoneyToCents(amount);
  const convertedCents =
    effectiveRate !== null && amountCents !== null ? convert(amountCents, effectiveRate) : null;

  function swap() {
    setFrom(to);
    setTo(from);
  }

  async function refresh() {
    setError("");
    setBusy(true);
    try {
      const { rate, fetchedAt } = await fetchRate(from, to);
      await updateSettings({ fxCache: { base: from, quote: to, rate, fetchedAt, manual: false } });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Couldn't fetch a rate — check your connection, or enter one manually below.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function useManual() {
    const rate = Number.parseFloat(manualRate);
    if (!rate || rate <= 0) {
      setError("Enter a rate greater than zero.");
      return;
    }
    setError("");
    await updateSettings({
      fxCache: { base: from, quote: to, rate, fetchedAt: Date.now(), manual: true },
    });
    setManualRate("");
  }

  return (
    <div className="app">
      <Header title="Currency calculator" back />
      <main className="app-main">
        <section className="card">
          <div className="field">
            <label htmlFor="calc-amount">Amount</label>
            <input
              id="calc-amount"
              className="num"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <div className="field-row" style={{ alignItems: "flex-end" }}>
            <div className="field">
              <label htmlFor="calc-from">From</label>
              <select id="calc-from" value={from} onChange={(e) => setFrom(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="btn ghost" aria-label="Swap currencies" onClick={swap}>
              ⇄
            </button>
            <div className="field">
              <label htmlFor="calc-to">To</label>
              <select id="calc-to" value={to} onChange={(e) => setTo(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="net" style={{ marginTop: 14 }}>
            {convertedCents !== null && amountCents !== null
              ? formatMoney(convertedCents, to)
              : "—"}
          </div>
          <div className="sub">
            {effectiveRate !== null
              ? `1 ${from} = ${effectiveRate.toFixed(4)} ${to} · ${cache!.manual ? "entered by you" : formatRateAge(cache!.fetchedAt)}`
              : "No rate yet for this pair — fetch one or enter it below."}
          </div>

          <button className="btn primary block" onClick={refresh} disabled={busy} style={{ marginTop: 14 }}>
            {busy ? "Fetching…" : "Fetch today's rate"}
          </button>
          <p className="muted" style={{ fontSize: "0.8rem", marginTop: 8 }}>
            This is the only time {APP_NAME} goes online — a rate lookup for the currency pair above,
            fetched only when you tap this button. No personal or ledger data is sent.
          </p>

          <div className="field" style={{ marginTop: 10 }}>
            <label htmlFor="calc-manual">Or enter today's rate yourself</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id="calc-manual"
                className="num"
                inputMode="decimal"
                value={manualRate}
                onChange={(e) => setManualRate(e.target.value)}
                placeholder={`1 ${from} = ? ${to}`}
                style={{ flex: 1 }}
              />
              <button type="button" className="btn" onClick={useManual}>
                Use
              </button>
            </div>
          </div>

          {error && <p style={{ color: "var(--negative)" }}>{error}</p>}
        </section>
      </main>
    </div>
  );
}
