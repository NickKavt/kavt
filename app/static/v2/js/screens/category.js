// A category: add an operation, see the month's operations by day, tap one to change it.

import { html, useEffect, useState } from "../../vendor/preact-htm.js";
import { t, errorText, locale } from "../i18n.js";
import { money, usedCurrencies, ymd, parseYmd, today, sameMonth, dayTitle, weekday, monthStart } from "../format.js";
import { useStore, openSheet, closeSheet, toast, state } from "../store.js";
import { loadDetails, addOperation, refresh, createRecurring, bulkUpdateOperations } from "../data.js";
import { evalAmount } from "../calc.js";
import { haptic, tell, tg } from "../tg.js";
import { back } from "../router.js";
import { MoneyField, DateCell, Seg, Empty, ListSelect, lastCurrency, rememberCurrency, keepFocus } from "../ui.js";
import { MonthBar, limitState } from "./home.js";
import { AccountPicker, activeAccounts, everydayAccounts, defaultAccount, rememberAccount, accountLabel, BeforeStart } from "./accounts.js";

/** Marks the savings starting balance; the server leaves it out of month balances. */
export const INITIAL_NOTE = "Первоначальная сумма";
import { EVERY } from "./tools.js";

/** Date a new operation gets: today in the current month, else the month's first day. */
export function defaultDate(month) {
  return sameMonth(month, today()) ? ymd(today()) : ymd(monthStart(month));
}

const subKey = id => `budget:v2:sub:${id}`;
function lastSub(id) {
  try {
    const v = localStorage.getItem(subKey(id));
    return v === null || v === "" ? null : Number(v);
  } catch {
    return null;
  }
}

/** Form for a new operation; also used by the quick-add sheet on the home screen. */
const capital = s => s.charAt(0).toUpperCase() + s.slice(1);

export function AddForm({ category, details, onSaved, autofocus, catSelect }) {
  const s = useStore();
  const [amount, setAmount] = useState("");
  const accounts = everydayAccounts(s);
  const [account, setAccount] = useState(() => defaultAccount(accounts, null, s.me?.id)?.id ?? null);
  const [currency, setCurrency] = useState(() => accounts.find(a => a.id === account)?.currency || lastCurrency());
  const [note, setNote] = useState("");
  const [date, setDate] = useState(defaultDate(s.month));
  // The account sets the currency; a currency picked by hand moves to an account in it.
  const pickAccount = id => {
    setAccount(id);
    const a = accounts.find(x => x.id === id);
    if (a) setCurrency(a.currency);
  };
  const pickCurrency = c => {
    setCurrency(c);
    if (accounts.find(x => x.id === account)?.currency !== c) setAccount(defaultAccount(accounts, c, s.me?.id)?.id ?? null);
  };
  const subs = details?.subcategories || [];
  // With subcategories, one of them is always picked: the last used, else the first.
  const pickSub = id => (subs.some(x => x.id === id) ? id : subs[0]?.id ?? null);
  const [sub, setSub] = useState(() => pickSub(lastSub(category.id)));
  const [busy, setBusy] = useState(false);
  // "" or week, month, year: the operation then repeats from its date (src/recurring.rs).
  const [repeat, setRepeat] = useState("");
  // The month on screen changed: a new operation goes to that month by default.
  useEffect(() => setDate(defaultDate(s.month)), [ymd(s.month)]);
  useEffect(() => {
    if (!subs.some(x => x.id === sub)) setSub(pickSub(null));
  }, [subs.map(x => x.id).join()]);
  // Another category picked in the same form (quick add): its own last subcategory.
  useEffect(() => setSub(pickSub(lastSub(category.id))), [category.id, subs.length > 0]);

  const save = async () => {
    const value = evalAmount(amount);
    if (!(value > 0)) {
      haptic("error");
      return tell(t("form.enterAmount"));
    }
    setBusy(true);
    try {
      const op = { category, subcategoryId: sub, amount: value, currency, note: note.trim(), date, accountId: account };
      if (repeat) await createRecurring({ ...op, categoryId: sub ?? category.id, every: repeat, start: date });
      else await addOperation(op);
      haptic("success");
      rememberCurrency(currency);
      rememberAccount(account);
      try {
        localStorage.setItem(subKey(category.id), sub ?? "");
      } catch {}
      setAmount("");
      setNote("");
      const d = parseYmd(date);
      const saved = sameMonth(d, s.month) ? t("form.saved") : t("form.savedOn", { date: dayTitle(d) });
      toast(repeat ? `${saved} · ${t("every." + repeat)}` : saved);
      setRepeat("");
      await refresh();
      onSaved?.();
    } catch (e) {
      haptic("error");
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const label = category.type === "income" ? t("form.addIncome") : t("form.addExpense");
  return html`<div class="card form">
    <div class="pair">
      ${catSelect}
      ${subs.length > 0
        ? html`<${ListSelect} inline title=${t("form.subcategory")} value=${sub} onChange=${setSub}
            items=${subs.map(x => ({ value: x.id, label: x.name }))} />`
        : html`<div class="pair-cell">${details && html`<button type="button" class="pair-btn pair-hint"
            onClick=${() => { haptic(); openSheet("categoryEditor", { id: category.id }); }}><span class="pair-text">＋ ${t("form.addSubcategories")}</span></button>`}</div>`}
    </div>
    <${MoneyField} value=${amount} onInput=${setAmount} currency=${currency} onCurrency=${pickCurrency} autofocus=${autofocus} onEnter=${save} />
    <${AccountPicker} accounts=${accounts} value=${account} onChange=${pickAccount}
      label=${category.type === "income" ? t("accounts.toAccount") : ""} />
    <input class="field" placeholder=${t("form.note")} value=${note} onInput=${e => setNote(e.currentTarget.value)} maxlength="200" />
    <div class="pair">
      <${DateCell} value=${date} onChange=${setDate} />
      <div class="pair-cell repeat-cell">
        ${repeat
          ? html`<${ListSelect} inline title=${t("form.repeat")} value=${repeat} onChange=${setRepeat}
              items=${EVERY.map(x => ({ value: x, label: "🔁 " + capital(t("every." + x)) }))} />`
          : html`<button type="button" class="pair-btn" onPointerDown=${keepFocus} onClick=${() => { haptic(); setRepeat("month"); }}><span class="pair-text">🔁 ${t("form.repeat")}</span></button>`}
        <button type="button" class=${"switch" + (repeat ? " on" : "")} role="switch" onPointerDown=${keepFocus} aria-checked=${repeat ? "true" : "false"} aria-label=${t("form.repeat")}
          onClick=${() => { haptic(); setRepeat(repeat ? "" : "month"); }}></button>
      </div>
    </div>
    <${BeforeStart} accounts=${[accounts.find(a => a.id === account)]} date=${date} />
    <button type="button" class="btn btn-primary" disabled=${busy} onClick=${save}>${label}</button>
  </div>`;
}

function Breakdown({ details, currency }) {
  const groups = new Map();
  for (const op of details.transactions) {
    if (op.currency !== currency) continue;
    const name = op.subcategory_name && op.subcategory_name !== details.name ? op.subcategory_name : t("form.noSubcategory");
    groups.set(name, (groups.get(name) || 0) + signed(op));
  }
  // Shares only make sense for what is there: a subcategory emptied by withdrawals drops out.
  const rows = [...groups.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (rows.length < 2) return null;
  const sum = rows.reduce((a, [, v]) => a + v, 0);
  return html`<div class="card">
    <div class="card-title">${t("cat.bySubcategory", { cur: currency })}</div>
    ${rows.map(([name, v]) => html`<div class="bar-row">
      <div class="bar-meta"><span>${name}</span><span class="muted">${money(v, currency)} · ${Math.round((v / sum) * 100)}%</span></div>
      <div class="bar"><span style=${`width:${Math.max(3, (v / rows[0][1]) * 100)}%;background:${details.color}`}></span></div>
    </div>`)}
  </div>`;
}

/** An operation's amount as it counts: a withdrawal from savings is negative. */
export function signed(op) {
  return op.source === "withdrawal" ? -op.amount : op.amount;
}

/** An operation in another currency, in the budget's main one at the rate of its own day. */
export function converted(op) {
  // Someone who turned conversion off in Settings sees amounts in their own currency only.
  if (state.me?.show_converted === false) return "";
  return op.rate && op.rate_to && op.rate_to !== op.currency ? money(op.amount * op.rate, op.rate_to) : "";
}

export function OperationList({ ops, onOpen, showCategory, fallbackTitle = "", selection, onToggle }) {
  const accounts = useStore().home?.accounts || [];
  if (!ops.length) return html`<${Empty}>${t("cat.noOperations")}<//>`;
  const picking = selection != null;
  // Which account paid is worth showing only when there is more than one.
  const accountOf = op => (accounts.length > 1 ? accounts.find(a => a.id === op.account_id) : null);
  const days = new Map();
  for (const op of ops) {
    if (!days.has(op.transaction_date)) days.set(op.transaction_date, []);
    days.get(op.transaction_date).push(op);
  }
  return html`<div class="ops">
    ${[...days.entries()].map(([day, list]) => {
      const d = parseYmd(day);
      const diff = Math.round((today() - d) / 86400000);
      const title = diff === 0 ? t("common.today") : diff === 1 ? t("common.yesterday") : `${dayTitle(d)}, ${weekday(d)}`;
      return html`<div class="ops-day">${title}</div>
        ${list.map(op => {
          const initial = op.type === "savings" && String(op.note || "").startsWith(INITIAL_NOTE);
          const where = showCategory ? `${op.category_emoji} ${op.subcategory_name || op.category_name}` : op.subcategory_name;
          // Without a subcategory the description is the clearest title.
          const taken = op.source === "withdrawal";
          // A withdrawal or the half of a transfer says so under the account's name.
          const kindLabel = op.pair_id ? (taken ? t("transfer.out") : t("transfer.in")) : taken ? t("savings.withdrawal") : "";
          const title = initial ? t("savings.start") : where || op.note || kindLabel || fallbackTitle;
          const note = initial ? "" : [kindLabel !== title && kindLabel, op.note !== title && op.note].filter(Boolean).join(" · ");
          const checked = picking && selection.has(op.id);
          return html`<button type="button" class=${
            "op" + (picking ? " op-pick" : "") + (checked ? " selected" : "")
          } aria-pressed=${picking ? String(checked) : undefined}
            onClick=${() => (picking ? onToggle?.(op) : onOpen?.(op))}>
          ${picking && html`<span class="op-check">${checked ? "✓" : ""}</span>`}
          <span class="op-main">
            <span class="op-title">${title}</span>
            ${note && html`<span class="op-note">${note}</span>`}
            ${(op.actor_name || accountOf(op)) && html`<span class="op-who">${[accountOf(op) && accountLabel(accountOf(op)), op.actor_name].filter(Boolean).join(" · ")}</span>`}
          </span>
          <span class="op-amounts">
            <span class=${
              "op-amount op-" + (taken ? "withdrawal" : op.type)
            }>${op.type === "expense" || taken ? "−" : "+"}${money(op.amount, op.currency)}</span>
            ${converted(op) && html`<span class="op-conv">≈ ${converted(op)}</span>`}
          </span>
        </button>`;
        })}`;
    })}
  </div>`;
}

/** Whether the selected operations are plain expenses or incomes: only those change in bulk. */
const plainOp = op => (op.type === "expense" || op.type === "income") && !op.source;

/**
 * The operations list with selection: pick several and change their category, account or
 * day together. Used on the category screen, in the reports and in the search.
 */
export function OpsSection({ ops, showCategory, onOpen, fallbackTitle = "" }) {
  const s = useStore();
  const [sel, setSel] = useState(null);
  const picking = sel != null;
  const chosen = picking ? ops.filter(o => sel.has(o.id)) : [];
  const plain = chosen.length > 0 && chosen.every(plainOp);
  const type = plain && chosen.every(o => o.type === chosen[0].type) ? chosen[0].type : null;
  const currency = plain && chosen.every(o => o.currency === chosen[0].currency) ? chosen[0].currency : null;
  const accounts = currency ? activeAccounts(s).filter(a => a.currency === currency) : [];
  const toggle = op => setSel(prev => {
    const next = new Set(prev);
    if (next.has(op.id)) next.delete(op.id);
    else next.add(op.id);
    return next;
  });
  const apply = async patch => {
    try {
      const res = await bulkUpdateOperations(chosen.map(o => o.id), patch);
      haptic("success");
      setSel(null);
      closeSheet();
      toast(t("bulk.done", { n: res.updated }) + (res.skipped > 0 ? ` · ${t("bulk.skipped", { n: res.skipped })}` : ""));
      await refresh();
    } catch (e) {
      haptic("error");
      toast(errorText(e), "error");
    }
  };
  return html`<div>
    <div class="section-head">
      <div class="section-title">${t("cat.operations", { n: ops.length })}</div>
      ${!picking && ops.length > 0 && html`<button type="button" class="chip" onClick=${() => { haptic(); setSel(new Set()); }}>${t("bulk.select")}</button>`}
      ${picking && html`<div class="section-actions">
        <span class="muted small">${t("bulk.chosen", { n: sel.size })}</span>
        <button type="button" class="chip" onClick=${() => { haptic(); setSel(new Set(ops.map(o => o.id))); }}>${t("bulk.all")}</button>
        <button type="button" class="chip" onClick=${() => { haptic(); setSel(null); }}>${t("bulk.cancel")}</button>
      </div>`}
    </div>
    <${OperationList} ops=${ops} showCategory=${showCategory} fallbackTitle=${fallbackTitle} onOpen=${onOpen}
      selection=${sel} onToggle=${toggle} />
    ${picking && html`<div class="bulk-bar">
      <button type="button" class="btn btn-primary btn-small" disabled=${!sel.size} onClick=${() => {
        if (!type) return tell(t("bulk.noMove"));
        openSheet("pickCategory", { type, allowSub: true, onPick: id => apply({ category_id: id }) });
      }}>📁 ${t("form.category")}</button>
      <button type="button" class="btn btn-small" disabled=${!sel.size} onClick=${() => {
        if (!currency) return tell(t("bulk.noAccount"));
        if (!accounts.length) return tell(t("bulk.noAccounts"));
        openSheet("bulkAccount", { accounts, onPick: id => apply({ account_id: id }) });
      }}>💳 ${t("accounts.account")}</button>
      <button type="button" class="btn btn-small" disabled=${!sel.size} onClick=${() => {
        if (!plain) return tell(t("bulk.noDate"));
        const same = chosen.every(o => o.transaction_date === chosen[0].transaction_date);
        openSheet("bulkDate", { date: same ? chosen[0].transaction_date : ymd(today()), onPick: d => apply({ transaction_date: d }) });
      }}>📅 ${t("form.date")}</button>
    </div>
    ${picking && html`<div class="bulk-gap"></div>`}`}
  </div>`;
}

/** The month against the category's limit: what is left and, this month, how much a day. */
function LimitCard({ category, month }) {
  const l = limitState(category);
  if (!l) return null;
  const now = today();
  const days = sameMonth(month, now) ? new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1 : 0;
  return html`<div class="limit-card">
    <div class="limit-card-line">
      <span>${t("limit.of", { spent: money(l.spent, l.cur), limit: money(l.limit, l.cur) })}</span>
      <span class=${"limit-text-" + l.level}>${l.level === "over" ? t("limit.over", { sum: money(-l.left, l.cur) }) : t("limit.left", { sum: money(l.left, l.cur) })}</span>
    </div>
    <span class="cat-bar"><span class=${"limit-" + l.level} style=${`width:${Math.min(l.ratio, 1) * 100}%;${l.level === "ok" ? `background:${category.color}` : ""}`}></span></span>
    ${days > 0 && l.left > 0 && html`<div class="muted small">${t("limit.perDay", { sum: money(Math.floor(l.left / days), l.cur) })}</div>`}
    ${l.expected && l.level !== "over" && html`<div class="small limit-text-warn">${t("limit.pace", { sum: money(l.expected, l.cur), over: money(l.expected - l.limit, l.cur) })}</div>`}
    ${l.partial && html`<div class="muted small">${t("limit.partial")}</div>`}
  </div>`;
}

/** A percent as people write it: 17,5 rather than 17.500. */
export function pct(v) {
  return Number(v || 0).toLocaleString(locale(), { maximumFractionDigits: 3 });
}

function shortDate(s) {
  return parseYmd(s).toLocaleDateString(locale(), { day: "numeric", month: "long" });
}

export function Category({ id }) {
  const s = useStore();
  const details = s.details[id];
  const category = s.home?.categories.find(c => c.id === id) || details;
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!details) loadDetails(id).catch(e => setError(errorText(e)));
  }, [id, ymd(s.month)]);
  if (error && !details) return html`<${MonthBar} /><${Empty}>${error}<//>`;
  if (!details || !category) return html`<${MonthBar} /><${Empty}>${t("common.loading")}<//>`;

  const totals = category.type === "income" ? s.home?.month_summary?.income : details.totals_by_currency;
  const used = usedCurrencies(totals);
  const opsCurrencies = usedCurrencies(details.transactions.reduce((m, o) => ((m[o.currency] = (m[o.currency] || 0) + signed(o)), m), {}));
  const ops = details.transactions.map(o => ({ ...o, subcategory_name: o.subcategory_name === details.name ? null : o.subcategory_name }));

  return html`<div>
    <${MonthBar} />
    <div class="cat-head" style=${`--cat:${details.color}`}>
      ${!tg?.initData && html`<button type="button" class="icon-btn cat-back" onClick=${back} aria-label=${t("nav.back")}>‹</button>`}
      <span class="cat-emoji">${details.emoji}</span>
      <span class="cat-head-name">${details.name}</span>
      ${category.type !== "savings" && html`<span class="cat-amounts">${(used.length ? used : [lastCurrency()]).map(c => html`<span>${money(totals?.[c] || 0, c)}</span>`)}</span>`}
    </div>
    ${category.type === "expense" && html`<${LimitCard} category=${category} month=${s.month} />`}
    <${AddForm} category=${category} details=${details} />
    ${opsCurrencies.map(c => html`<${Breakdown} details=${details} currency=${c} />`)}
    <${OpsSection} ops=${ops} fallbackTitle=${details.name} onOpen=${op => openSheet("editOperation", { op, categoryId: id })} />
  </div>`;
}
