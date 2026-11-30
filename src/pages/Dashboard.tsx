import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ref, onValue, get } from 'firebase/database';
import { database, auth } from '../firebase/config';
import { up } from '../utils/userDb';
import {
  Droplet, TrendingUp, TrendingDown, Users, HandCoins, Plus, BarChart3, ArrowUpRight,
  UserPlus, Receipt, Wallet, Download, ShieldCheck, Sun, Moon, CalendarDays, AlertTriangle,
  CheckCircle2, CloudOff, Trophy, Minus,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from 'recharts';
import { useLanguage } from '../contexts/LanguageContext';
import { formatIndianCurrency } from '../utils/rateCalculator';
import { flattenMilkCollection, type FlatEntry } from '../utils/quality';
import { getQueueCount } from '../services/offlineQueue';
import { SYNC_STATUS } from '../services/syncService';

interface DashboardProps {
  onNavigate?: (page: string) => void;
}

// ---------- helpers ----------
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monthKey = (d: Date) => ymd(d).slice(0, 7);
const prevMonthKey = (m: string) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${pad(mo - 1)}`; };
const daysInMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
const fmtL = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 1 });
const fmtRs = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const pct = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : null);

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Count-up "odometer" for big numbers.
const useCountUp = (value: number, duration = 900) => {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (reducedMotion()) { setShown(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(a + (value - a) * eased);
      if (t < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return shown;
};

const CountUp: React.FC<{ value: number; format: (n: number) => string }> = ({ value, format }) => {
  const v = useCountUp(value);
  return <>{format(v)}</>;
};

const Delta: React.FC<{ value: number | null; suffix?: string; invert?: boolean }> = ({ value, suffix = '%', invert }) => {
  if (value == null || !isFinite(value)) return <span className="pill pill-flat"><Minus size={11} /> —</span>;
  const up = invert ? value < 0 : value >= 0;
  const Icon = value >= 0 ? TrendingUp : TrendingDown;
  return (
    <span className={`pill ${Math.abs(value) < 0.05 ? 'pill-flat' : up ? 'pill-up' : 'pill-down'}`}>
      <Icon size={11} /> {value >= 0 ? '+' : ''}{value.toFixed(1)}{suffix}
    </span>
  );
};

const Sparkline: React.FC<{ data: number[]; color: string; w?: number; h?: number }> = ({ data, color, w = 92, h = 34 }) => {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1), min = Math.min(...data, 0);
  const pts = data.map((v, i) => [(i / (data.length - 1)) * (w - 6) + 3, h - 4 - ((v - min) / (max - min || 1)) * (h - 8)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return (
    <svg width={w} height={h} aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r={3.5} fill={color} stroke="#fff" strokeWidth={1.5} />
    </svg>
  );
};

const Ring: React.FC<{ value: number; size?: number; stroke?: number; color: string; track?: string; handle?: boolean; children?: React.ReactNode }> =
  ({ value, size = 96, stroke = 10, color, track = 'rgba(122,90,76,0.12)', handle, children }) => {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const v = Math.max(0, Math.min(1, value));
    const angle = v * 2 * Math.PI - Math.PI / 2;
    return (
      <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
        <svg width={size} height={size} aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={`${c * v} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dasharray .8s ease' }} />
          {handle && v > 0 && (
            <circle cx={size / 2 + r * Math.cos(angle)} cy={size / 2 + r * Math.sin(angle)} r={stroke / 2 + 3} fill="#fff" stroke={color} strokeWidth={3} />
          )}
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          {children}
        </div>
      </div>
    );
  };

const tooltipStyle = {
  contentStyle: { background: 'rgba(255,250,246,0.97)', border: '1px solid rgba(122,90,76,0.18)', borderRadius: 14, color: '#1C1614', boxShadow: '0 10px 30px rgba(60,30,20,0.12)', fontSize: 13 },
  labelStyle: { fontWeight: 700, color: '#1C1614' },
};

// =====================================================================

const Dashboard: React.FC<DashboardProps> = ({ onNavigate }) => {
  const { t, language } = useLanguage();
  const L = (en: string, hi: string) => (language === 'hi' ? hi : en);
  const nav = (p: string) => onNavigate?.(p);

  const [mcData, setMcData] = useState<any>(null);
  const [loaded, setLoaded] = useState(false);
  const [farmersCount, setFarmersCount] = useState(0);
  const [repayments, setRepayments] = useState<{ date: string; amount: number }[]>([]);
  const [rateChart, setRateChart] = useState<any>(undefined);
  const [pendingSync, setPendingSync] = useState(0);
  const [chartRange, setChartRange] = useState<7 | 15 | 30>(15);
  const [leaderTab, setLeaderTab] = useState<'qty' | 'quality'>('qty');
  const [selectedMonth, setSelectedMonth] = useState(monthKey(new Date()));
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const unsubMc = onValue(ref(database, up('milkCollection')), (snap) => {
      setMcData(snap.exists() ? snap.val() : null);
      setLoaded(true);
    });
    const unsubFarmers = onValue(ref(database, up('farmers')), (snap) => {
      setFarmersCount(snap.exists() ? Object.keys(snap.val()).length : 0);
    });
    get(ref(database, up('farmerRepayments')))
      .then((snap) => {
        const rows: { date: string; amount: number }[] = [];
        if (snap.exists()) Object.values(snap.val()).forEach((r: any) => {
          if (r?.date) rows.push({ date: r.date, amount: parseFloat(r.amount || 0) || 0 });
        });
        setRepayments(rows);
      })
      .catch((e) => console.error('Dashboard: repayments read failed:', e));
    get(ref(database, 'globalRateConfig/current'))
      .then((snap) => setRateChart(snap.exists() ? snap.val() : null))
      .catch(() => setRateChart(null));

    getQueueCount().then(setPendingSync).catch(() => {});
    const onStatus = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (typeof d.pendingCount === 'number') setPendingSync(d.pendingCount);
    };
    window.addEventListener(SYNC_STATUS, onStatus);
    const timer = setInterval(() => setNow(new Date()), 60_000);

    return () => {
      unsubMc(); unsubFarmers();
      window.removeEventListener(SYNC_STATUS, onStatus);
      clearInterval(timer);
    };
  }, []);

  const flat: FlatEntry[] = useMemo(() => flattenMilkCollection(mcData), [mcData]);

  const today = ymd(now);
  const yesterday = ymd(addDays(now, -1));
  const curMonth = today.slice(0, 7);
  const lastMonth = prevMonthKey(curMonth);
  const dayOfMonth = now.getDate();
  const currentShift: 'Morning' | 'Evening' = now.getHours() < 14 ? 'Morning' : 'Evening';

  // ---------- core aggregates ----------
  const agg = useMemo(() => {
    const byDay: Record<string, { Morning: number; Evening: number; amount: number }> = {};
    const monthFarmers = new Set<string>(), lastMonthFarmers = new Set<string>();
    let mQty = 0, mAmt = 0, mFat = 0, mSnf = 0, mSnfN = 0, mN = 0;
    let lQty = 0, lQtyToDate = 0, lAmtToDate = 0, lFat = 0, lSnf = 0, lSnfN = 0, lN = 0;
    let todayCount = 0, todayShiftCount = 0;
    flat.forEach((e) => {
      const d = byDay[e.date] || (byDay[e.date] = { Morning: 0, Evening: 0, amount: 0 });
      if (e.shift === 'Evening') d.Evening += e.qty; else d.Morning += e.qty;
      d.amount += e.amount;
      if (e.date === today) { todayCount++; if (e.shift === currentShift) todayShiftCount++; }
      if (e.date.startsWith(curMonth)) {
        mQty += e.qty; mAmt += e.amount; mFat += e.fat; mN++; monthFarmers.add(e.farmerCode);
        if (e.snf != null && e.snf > 0) { mSnf += e.snf; mSnfN++; }
      } else if (e.date.startsWith(lastMonth)) {
        lQty += e.qty; lFat += e.fat; lN++; lastMonthFarmers.add(e.farmerCode);
        if (e.snf != null && e.snf > 0) { lSnf += e.snf; lSnfN++; }
        if (Number(e.date.slice(8, 10)) <= dayOfMonth) { lQtyToDate += e.qty; lAmtToDate += e.amount; }
      }
    });
    const dayQty = (k: string) => (byDay[k] ? byDay[k].Morning + byDay[k].Evening : 0);
    const series = Array.from({ length: 30 }, (_, i) => {
      const dt = addDays(now, i - 29);
      const k = ymd(dt);
      const b = byDay[k] || { Morning: 0, Evening: 0, amount: 0 };
      return { key: k, label: `${dt.getDate()}`, Morning: +b.Morning.toFixed(1), Evening: +b.Evening.toFixed(1), total: b.Morning + b.Evening, amount: b.amount };
    });
    return {
      byDay, series,
      todayQty: dayQty(today), todayAmt: byDay[today]?.amount || 0,
      // Compare like with like: if today's evening hasn't started, compare only mornings.
      yQty: byDay[yesterday] ? byDay[yesterday].Morning + (byDay[today]?.Evening ? byDay[yesterday].Evening : 0) : 0,
      todayCount, todayShiftCount,
      mQty, mAmt, lQty, lQtyToDate, lAmtToDate,
      avgFat: mN ? mFat / mN : 0, avgSnf: mSnfN ? mSnf / mSnfN : 0,
      lAvgFat: lN ? lFat / lN : 0, lAvgSnf: lSnfN ? lSnf / lSnfN : 0,
      activeFarmers: monthFarmers.size, lastActive: lastMonthFarmers.size,
      mMorning: flat.filter((e) => e.date.startsWith(curMonth) && e.shift !== 'Evening').reduce((s, e) => s + e.qty, 0),
    };
  }, [flat, today, yesterday, curMonth, lastMonth, dayOfMonth, currentShift, now]);

  const monthRepay = useMemo(() => repayments.filter((r) => r.date.startsWith(curMonth)).reduce((s, r) => s + r.amount, 0), [repayments, curMonth]);
  const lastRepay = useMemo(() => repayments.filter((r) => r.date.startsWith(lastMonth)).reduce((s, r) => s + r.amount, 0), [repayments, lastMonth]);

  // ---------- attention items ----------
  const attention = useMemo(() => {
    const items: { text: string; tone: 'red' | 'amber'; page?: string }[] = [];
    if (rateChart === null) items.push({ text: L('Rate chart upload nahi hua', 'रेट चार्ट अपलोड नहीं हुआ'), tone: 'red', page: 'rate-chart' });
    if (pendingSync > 0) items.push({ text: L(`${pendingSync} entries sync baaki`, `${pendingSync} एंट्री सिंक बाकी`), tone: 'amber' });
    if (loaded && now.getHours() >= 6 && agg.todayShiftCount === 0) {
      items.push({
        text: currentShift === 'Morning' ? L('Aaj subah ki entry shuru nahi hui', 'आज सुबह की एंट्री शुरू नहीं हुई') : L('Aaj shaam ki entry shuru nahi hui', 'आज शाम की एंट्री शुरू नहीं हुई'),
        tone: 'amber', page: 'milk-collection',
      });
    }
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateChart, pendingSync, loaded, agg.todayShiftCount, currentShift, language, now]);

  // ---------- leaderboard ----------
  const monthOptions = useMemo(() => {
    const s = new Set<string>([curMonth]);
    if (mcData) Object.keys(mcData).forEach((d) => s.add(d.slice(0, 7)));
    return Array.from(s).sort().reverse();
  }, [mcData, curMonth]);

  const leaders = useMemo(() => {
    const a: Record<string, { name: string; qty: number; amount: number; fat: number; snf: number; snfN: number; n: number }> = {};
    flat.filter((e) => e.date.startsWith(selectedMonth)).forEach((e) => {
      const r = a[e.farmerCode] || (a[e.farmerCode] = { name: e.farmerName, qty: 0, amount: 0, fat: 0, snf: 0, snfN: 0, n: 0 });
      r.qty += e.qty; r.amount += e.amount; r.fat += e.fat; r.n++;
      if (e.snf != null && e.snf > 0) { r.snf += e.snf; r.snfN++; }
    });
    const rows = Object.entries(a).map(([code, r]) => ({
      code, name: r.name, qty: r.qty, amount: r.amount, count: r.n,
      avgFat: r.n ? r.fat / r.n : 0, avgSnf: r.snfN ? r.snf / r.snfN : 0,
    }));
    return {
      qty: [...rows].sort((x, y) => y.qty - x.qty).slice(0, 6),
      quality: rows.filter((r) => r.count >= 5).sort((x, y) => (y.avgFat + y.avgSnf) - (x.avgFat + x.avgSnf)).slice(0, 6),
    };
  }, [flat, selectedMonth]);

  // ---------- recent feed ----------
  const recent = useMemo(() => {
    const order = (e: FlatEntry) => `${e.date}${e.shift === 'Evening' ? '2' : '1'}`;
    return [...flat].sort((a, b) => order(b).localeCompare(order(a))).slice(0, 7);
  }, [flat]);

  // ---------- heatmap (current month) ----------
  const heat = useMemo(() => {
    const total = daysInMonth(curMonth);
    const first = new Date(Number(curMonth.slice(0, 4)), Number(curMonth.slice(5, 7)) - 1, 1);
    const lead = (first.getDay() + 6) % 7; // Monday-first
    const cells: ({ day: number; qty: number; future: boolean } | null)[] = Array(lead).fill(null);
    let max = 0, active = 0;
    for (let d = 1; d <= total; d++) {
      const k = `${curMonth}-${pad(d)}`;
      const b = agg.byDay[k];
      const q = b ? b.Morning + b.Evening : 0;
      max = Math.max(max, q);
      if (q > 0) active++;
      cells.push({ day: d, qty: q, future: d > dayOfMonth });
    }
    return { cells, max, active, missed: Math.max(0, dayOfMonth - active) };
  }, [agg.byDay, curMonth, dayOfMonth]);

  // ---------- derived display ----------
  const userName = auth.currentUser?.displayName?.split(' ')[0] || '';
  const hour = now.getHours();
  const greet = language === 'hi'
    ? 'नमस्ते'
    : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const dateLine = now.toLocaleDateString(language === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const todayDelta = pct(agg.todayQty, agg.yQty);
  const monthAmtDelta = pct(agg.mAmt, agg.lAmtToDate);
  const range = agg.series.slice(30 - chartRange);
  const rangeTotal = range.reduce((s, d) => s + d.total, 0);
  const sparkQty = agg.series.slice(-10).map((d) => d.total);
  const sparkAmt = agg.series.slice(-10).map((d) => d.amount);
  const mEvening = agg.mQty - agg.mMorning;
  const daysLeft = daysInMonth(curMonth) - dayOfMonth;
  const toGo = Math.max(0, agg.lQty - agg.mQty);
  const targetPct = agg.lQty > 0 ? agg.mQty / agg.lQty : dayOfMonth / daysInMonth(curMonth);
  const monthName = (m: string) => new Date(m + '-01').toLocaleDateString(language === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric' });

  let delay = 0;
  const anim = () => ({ className: 'animate-fadeUp', style: { animationDelay: `${(delay++) * 60}ms` } as React.CSSProperties });

  const quickActions = [
    { id: 'milk-collection', icon: Droplet, title: L('Milk entry', 'दूध एंट्री'), meta: L(`Aaj ${agg.todayCount} entries`, `आज ${agg.todayCount} एंट्री`), tint: '#EE6A4D' },
    { id: 'farmer-master', icon: UserPlus, title: L('Naya farmer', 'नया किसान'), meta: L(`${farmersCount} registered`, `${farmersCount} पंजीकृत`), tint: '#4F7BF0' },
    { id: 'payment-register', icon: Receipt, title: L('Payment karo', 'भुगतान करें'), meta: formatIndianCurrency(agg.mAmt), tint: '#1FA391' },
    { id: 'deductions', icon: Wallet, title: L('Deduction / saman', 'कटौती / सामान'), meta: L('Feed, advance', 'दाना, एडवांस'), tint: '#C27A12' },
    { id: 'reports', icon: Download, title: L('Report nikalo', 'रिपोर्ट निकालें'), meta: L('Shift, payment, farmer', 'शिफ्ट, भुगतान, किसान'), tint: '#7C5CE0' },
    { id: 'settings', icon: ShieldCheck, title: L('Backup lo', 'बैकअप लें'), meta: L('Email + file', 'ईमेल + फ़ाइल'), tint: '#2F9E5B' },
  ];

  const kpis = [
    {
      label: t('todayCollection'), value: agg.todayQty, fmt: (n: number) => fmtL(n), unit: t('liters'),
      sub: formatIndianCurrency(agg.todayAmt), delta: todayDelta, deltaHint: L('kal se', 'कल से'),
      icon: Droplet, spark: sparkQty, color: '#4F7BF0', highlight: false,
    },
    {
      label: L('This month earnings', 'इस महीने की कमाई'), value: agg.mAmt, fmt: fmtRs, unit: '',
      sub: L(`${fmtL(agg.mQty)} L · ${monthName(curMonth)}`, `${fmtL(agg.mQty)} ली · ${monthName(curMonth)}`),
      delta: monthAmtDelta, deltaHint: L('pichhle mahine se', 'पिछले महीने से'),
      icon: TrendingUp, spark: sparkAmt, color: '#fff', highlight: true,
    },
    {
      label: t('totalFarmers'), value: farmersCount, fmt: (n: number) => Math.round(n).toString(), unit: '',
      sub: L(`${agg.activeFarmers} ne is mahine doodh diya`, `${agg.activeFarmers} ने इस महीने दूध दिया`),
      delta: agg.lastActive ? pct(agg.activeFarmers, agg.lastActive) : null, deltaHint: L('active', 'सक्रिय'),
      icon: Users, spark: [], color: '#1FA391', highlight: false,
    },
    {
      label: L('Repayments this month', 'इस महीने वसूली'), value: monthRepay, fmt: fmtRs, unit: '',
      sub: L('Bakaya wapas aaya', 'बकाया वापस आया'),
      delta: pct(monthRepay, lastRepay), deltaHint: '',
      icon: HandCoins, spark: [], color: '#C27A12', highlight: false,
    },
  ];

  return (
    <div className="page-wrapper" style={{ padding: '6px 4px 24px' }}>
      {/* ---------- Header ---------- */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 animate-fadeUp" style={{ marginBottom: 16, padding: '4px 6px' }}>
        <div>
          <h1 style={{ fontSize: 'clamp(28px, 3.2vw, 40px)', fontWeight: 800, letterSpacing: '-1.4px', color: 'var(--ink)', lineHeight: 1.1 }}>
            {greet}{userName ? `, ${userName}` : ''}
          </h1>
          <p style={{ marginTop: 6, fontSize: 14, color: 'var(--muted)' }}>
            {dateLine} ·{' '}
            {attention.length === 0
              ? <span style={{ color: '#1F7A43', fontWeight: 600 }}>{L('Sab theek hai', 'सब ठीक है')} ✓</span>
              : <span style={{ color: 'var(--brand-strong)', fontWeight: 700 }}>
                  {L(`${attention.length} ${attention.length === 1 ? 'cheez' : 'cheezein'} dhyaan maangti hain`, `${attention.length} बातों पर ध्यान दें`)}
                </span>}
          </p>
          {(attention.length > 0 || rateChart) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {attention.map((a, i) => (
                <button key={i} onClick={() => a.page && nav(a.page)} className="pill"
                  style={{ border: 'none', cursor: a.page ? 'pointer' : 'default', padding: '5px 11px', fontSize: 12,
                    background: a.tone === 'red' ? '#FDE2E2' : '#FCEFD9', color: a.tone === 'red' ? '#B42318' : '#8A5208' }}>
                  {a.tone === 'red' ? <AlertTriangle size={12} /> : <CloudOff size={12} />} {a.text}
                </button>
              ))}
              {rateChart && (
                <span className="pill pill-up" style={{ padding: '5px 11px', fontSize: 12 }}>
                  <CheckCircle2 size={12} /> Rate chart · {rateChart.effectiveFrom}
                </span>
              )}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn-ghost" onClick={() => nav('reports')}><BarChart3 size={15} /> {t('reports')}</button>
          <button className="btn-primary" onClick={() => nav('milk-collection')}><Plus size={16} /> {L('Milk entry', 'दूध एंट्री')}</button>
        </div>
      </div>

      <div className="bento-shell">
        <div className="bento">
          {/* ---------- Hero ---------- */}
          <section className="span-4 animate-fadeUp" style={{
            ...anim().style,
            borderRadius: 'var(--r-xl)', padding: 'clamp(20px, 3vw, 30px)', color: '#fff', position: 'relative', overflow: 'hidden',
            background: 'linear-gradient(125deg, #E8603F 0%, #C9472C 55%, #A33620 100%)',
            boxShadow: '0 20px 50px rgba(194,69,45,0.30), inset 0 1px 0 rgba(255,255,255,0.35)',
          }}>
            <div aria-hidden style={{ position: 'absolute', right: -80, top: -90, width: 320, height: 320, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,214,190,0.35), transparent 70%)' }} />
            <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-end', justifyContent: 'space-between' }}>
              <div style={{ maxWidth: 620 }}>
                <span className="pill" style={{ background: 'rgba(255,255,255,0.18)', color: '#fff', border: '1px solid rgba(255,255,255,0.35)', padding: '5px 12px', fontSize: 12 }}>
                  <span className="live-dot" style={{ color: '#FFE2D4' }} />
                  {currentShift === 'Morning' ? L('Subah ki shift', 'सुबह की शिफ्ट') : L('Shaam ki shift', 'शाम की शिफ्ट')} · {L(`${agg.todayCount} entries aaj`, `आज ${agg.todayCount} एंट्री`)}
                </span>
                <h2 style={{ fontSize: 'clamp(26px, 3.4vw, 42px)', fontWeight: 800, letterSpacing: '-1.2px', lineHeight: 1.12, marginTop: 14 }}>
                  {language === 'hi'
                    ? <>आज <span className="num">{fmtL(agg.todayQty)}</span> लीटर <span className="serif-accent">दूध</span> आया</>
                    : <>Aaj <span className="num">{fmtL(agg.todayQty)}</span> L <span className="serif-accent">doodh</span> aaya</>}
                </h2>
                <p style={{ marginTop: 8, fontSize: 14.5, color: 'rgba(255,255,255,0.92)' }}>
                  {todayDelta == null
                    ? L('Kal ka data nahi hai, tulna baad mein dikhegi.', 'कल का डेटा नहीं है, तुलना बाद में दिखेगी।')
                    : todayDelta >= 0
                      ? L(`Kal se ${todayDelta.toFixed(1)}% zyada. Isi tarah chalte rahein.`, `कल से ${todayDelta.toFixed(1)}% ज़्यादा। ऐसे ही चलते रहें।`)
                      : L(`Kal se ${Math.abs(todayDelta).toFixed(1)}% kam. Baaki shift abhi baaki ho sakti hai.`, `कल से ${Math.abs(todayDelta).toFixed(1)}% कम। बाकी शिफ्ट अभी बाकी हो सकती है।`)}
                </p>
                <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
                  <button onClick={() => nav('milk-collection')} className="btn-secondary" style={{ padding: '10px 18px', fontSize: 14, color: '#A33620' }}>
                    {L('Entry kholo', 'एंट्री खोलें')} <ArrowUpRight size={15} />
                  </button>
                  <button onClick={() => nav('payment-register')} style={{ padding: '10px 18px', fontSize: 14, fontWeight: 600, borderRadius: 999, background: 'transparent', color: '#fff', border: '1px solid rgba(255,255,255,0.6)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Receipt size={15} /> {t('paymentRegister')}
                  </button>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, auto)' }}>
                {[
                  { v: <CountUp value={agg.mQty} format={fmtL} />, l: L('L is mahine', 'ली इस महीने') },
                  { v: <CountUp value={agg.activeFarmers} format={(n) => Math.round(n).toString()} />, l: L('active farmers', 'सक्रिय किसान') },
                  { v: agg.avgFat ? agg.avgFat.toFixed(1) : '—', l: L('avg FAT', 'औसत FAT') },
                ].map((s, i) => (
                  <div key={i} style={{ padding: i ? '4px 0 4px clamp(12px, 2vw, 22px)' : '4px clamp(12px, 2vw, 22px) 4px 0', borderLeft: i ? '1px solid rgba(255,255,255,0.3)' : 'none' }}>
                    <div className="big-num" style={{ fontSize: 'clamp(22px, 2.6vw, 36px)' }}>{s.v}</div>
                    <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.88)', marginTop: 6 }}>{s.l}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* ---------- KPI tiles ---------- */}
          {kpis.map((k) => {
            const Icon = k.icon;
            const hl = k.highlight;
            const a = anim();
            return (
              <div key={k.label} className={`bento-card lift ${a.className}`} style={{
                ...a.style, position: 'relative', overflow: 'hidden',
                ...(hl ? { background: 'linear-gradient(140deg, #EE6A4D, #C2452D)', border: '1px solid rgba(255,255,255,0.35)', color: '#fff' } : {}),
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <span style={{ width: 40, height: 40, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: hl ? 'rgba(255,255,255,0.2)' : `${k.color}1F`, color: hl ? '#fff' : k.color }}>
                    <Icon size={18} />
                  </span>
                  <span title={k.deltaHint} style={hl ? { filter: 'saturate(0.9)' } : undefined}><Delta value={k.delta} /></span>
                </div>
                <div className="big-num" style={{ fontSize: 'clamp(28px, 2.4vw, 38px)', marginTop: 18 }}>
                  <CountUp value={k.value} format={k.fmt} />
                  {k.unit && <span style={{ fontSize: 15, fontWeight: 600, marginLeft: 6, letterSpacing: 0, opacity: 0.75 }}>{k.unit}</span>}
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, marginTop: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: hl ? '#fff' : 'var(--ink)' }}>{k.label}</div>
                    <div style={{ fontSize: 12.5, color: hl ? 'rgba(255,255,255,0.88)' : 'var(--muted)', marginTop: 2 }}>{k.sub}</div>
                  </div>
                  <Sparkline data={k.spark} color={hl ? '#fff' : k.color} />
                </div>
              </div>
            );
          })}

          {/* ---------- Collection chart ---------- */}
          {(() => { const a = anim(); return (
          <section className={`bento-card span-3 ${a.className}`} style={a.style}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h3 className="card-title">{L('Collection trend', 'संग्रह का रुझान')}</h3>
                <p className="card-meta">{L(`Pichhle ${chartRange} din · kul ${fmtL(rangeTotal)} L`, `पिछले ${chartRange} दिन · कुल ${fmtL(rangeTotal)} ली`)}</p>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div role="tablist" aria-label="Range" style={{ display: 'flex', background: 'rgba(122,90,76,0.10)', borderRadius: 999, padding: 3 }}>
                  {([7, 15, 30] as const).map((r) => (
                    <button key={r} role="tab" aria-selected={chartRange === r} onClick={() => setChartRange(r)}
                      style={{ border: 'none', borderRadius: 999, padding: '6px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
                        background: chartRange === r ? '#fff' : 'transparent', color: chartRange === r ? 'var(--ink)' : 'var(--muted)',
                        boxShadow: chartRange === r ? 'var(--shadow-sm)' : 'none' }}>
                      {r} {L('din', 'दिन')}
                    </button>
                  ))}
                </div>
                <button className="btn-primary" style={{ padding: '8px 14px', fontSize: 13 }} onClick={() => nav('milk-collection')}>
                  <Plus size={14} /> {L('Entry', 'एंट्री')}
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 12, fontSize: 12.5, color: 'var(--ink-2)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 12, height: 12, borderRadius: 4, background: 'repeating-linear-gradient(135deg, #EE6A4D 0 3px, #F7B4A3 3px 6px)' }} /> {L('Subah', 'सुबह')}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 12, height: 12, borderRadius: 4, background: '#2A211E' }} /> {L('Shaam', 'शाम')}
              </span>
            </div>
            <div style={{ height: 260, marginTop: 8 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={range} barCategoryGap={chartRange === 30 ? '18%' : '28%'}>
                  <defs>
                    <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                      <rect width="6" height="6" fill="#F7B4A3" />
                      <rect width="3" height="6" fill="#EE6A4D" />
                    </pattern>
                  </defs>
                  <CartesianGrid strokeDasharray="4 4" stroke="rgba(122,90,76,0.18)" vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} interval={chartRange === 30 ? 2 : 0}
                    tick={(p: any) => (
                      <text x={p.x} y={p.y + 12} textAnchor="middle" fontSize={11.5}
                        fontWeight={p.payload.index === range.length - 1 ? 800 : 500}
                        fill={p.payload.index === range.length - 1 ? '#1C1614' : '#6E5E58'}>{p.payload.value}</text>
                    )} />
                  <YAxis tick={{ fill: '#6E5E58', fontSize: 11.5 }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip cursor={{ fill: 'rgba(238,106,77,0.08)' }} {...tooltipStyle}
                    labelFormatter={(_l: any, p: any) => p?.[0]?.payload?.key || ''}
                    formatter={(v: any, n: any) => [`${v} L`, n === 'Morning' ? L('Subah', 'सुबह') : L('Shaam', 'शाम')]} />
                  <Bar dataKey="Morning" stackId="a" fill="url(#hatch)" radius={[0, 0, 6, 6]}>
                    {range.map((_, i) => <Cell key={i} opacity={i === range.length - 1 ? 1 : 0.82} />)}
                  </Bar>
                  <Bar dataKey="Evening" stackId="a" fill="#2A211E" radius={[6, 6, 0, 0]}>
                    {range.map((_, i) => <Cell key={i} fill={i === range.length - 1 ? '#C2452D' : '#2A211E'} opacity={i === range.length - 1 ? 1 : 0.85} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
          ); })()}

          {/* ---------- Shift split donut ---------- */}
          {(() => { const a = anim(); const total = agg.mQty || 0; const donut = [
            { name: L('Subah', 'सुबह'), value: +agg.mMorning.toFixed(1), color: '#EE6A4D', icon: Sun },
            { name: L('Shaam', 'शाम'), value: +mEvening.toFixed(1), color: '#2A211E', icon: Moon },
          ]; return (
          <section className={`bento-card ${a.className}`} style={a.style}>
            <h3 className="card-title">{L('Shift ka hissa', 'शिफ्ट का हिस्सा')}</h3>
            <p className="card-meta">{monthName(curMonth)}</p>
            <div style={{ position: 'relative', height: 170, marginTop: 6 }}>
              {total > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={donut} dataKey="value" innerRadius="66%" outerRadius="92%" paddingAngle={3} stroke="none" startAngle={90} endAngle={-270}>
                      {donut.map((d) => <Cell key={d.name} fill={d.color} />)}
                    </Pie>
                    <Tooltip {...tooltipStyle} formatter={(v: any, n: any) => [`${v} L`, n]} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Ring value={0} size={150} stroke={18} color="#EE6A4D" />
                </div>
              )}
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <div className="big-num" style={{ fontSize: 24 }}>{fmtL(total)}</div>
                <div className="card-meta" style={{ fontSize: 11.5 }}>{L('litre kul', 'लीटर कुल')}</div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
              {donut.map((d) => { const I = d.icon; return (
                <div key={d.name} style={{ background: 'var(--surface-2)', borderRadius: 16, padding: '10px 12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--ink-2)', fontWeight: 600 }}>
                    <I size={13} color={d.color} /> {d.name}
                  </div>
                  <div className="num" style={{ fontWeight: 800, fontSize: 16, marginTop: 2 }}>{fmtL(d.value)} L</div>
                  <div className="card-meta" style={{ fontSize: 11.5 }}>{total ? ((d.value / total) * 100).toFixed(0) : 0}%</div>
                </div>
              ); })}
            </div>
          </section>
          ); })()}

          {/* ---------- Quick actions ---------- */}
          {(() => { const a = anim(); return (
          <section className={`bento-card span-2 ${a.className}`} style={a.style}>
            <h3 className="card-title">{L('Jaldi kaam', 'जल्दी काम')}</h3>
            <p className="card-meta">{L('Roz ke kaam ek click mein', 'रोज़ के काम एक क्लिक में')}</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginTop: 14 }}>
              {quickActions.map((q) => { const I = q.icon; return (
                <button key={q.id} onClick={() => nav(q.id)} className="lift" style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px 10px 10px', borderRadius: 999,
                  background: 'rgba(255,255,255,0.7)', border: '1px solid var(--glass-border)', cursor: 'pointer', textAlign: 'left', minWidth: 0,
                }}>
                  <span style={{ width: 38, height: 38, borderRadius: '50%', background: `${q.tint}1F`, color: q.tint, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <I size={17} />
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, color: 'var(--ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{q.title}</span>
                    <span style={{ display: 'block', fontSize: 11.5, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{q.meta}</span>
                  </span>
                </button>
              ); })}
            </div>
          </section>
          ); })()}

          {/* ---------- Month vs last month ---------- */}
          {(() => { const a = anim(); return (
          <section className={`bento-card ${a.className}`} style={a.style}>
            <h3 className="card-title">{L('Mahine ka lakshya', 'महीने का लक्ष्य')}</h3>
            <p className="card-meta">{agg.lQty > 0 ? L(`Pichhla mahina: ${fmtL(agg.lQty)} L`, `पिछला महीना: ${fmtL(agg.lQty)} ली`) : L('Mahine ka kitna hissa beeta', 'महीने का कितना हिस्सा बीता')}</p>
            <div style={{ display: 'flex', justifyContent: 'center', margin: '14px 0 12px' }}>
              <Ring value={targetPct} size={128} stroke={12} color="#EE6A4D" handle>
                <div className="big-num" style={{ fontSize: 28 }}>{Math.round(targetPct * 100)}%</div>
                <div className="card-meta" style={{ fontSize: 11 }}>{agg.lQty > 0 ? L('pichhle ka', 'पिछले का') : L('mahina', 'महीना')}</div>
              </Ring>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {[
                { v: agg.lQty > 0 ? fmtL(toGo) : '—', l: L('Baaki L', 'बाकी ली') },
                { v: String(daysLeft), l: L('Din baaki', 'दिन बाकी') },
                { v: agg.lQty > 0 && daysLeft > 0 ? fmtL(toGo / daysLeft) : '—', l: L('Roz L', 'रोज़ ली') },
              ].map((s) => (
                <div key={s.l} style={{ background: 'var(--surface-2)', borderRadius: 14, padding: '8px 6px', textAlign: 'center' }}>
                  <div className="num" style={{ fontWeight: 800, fontSize: 15 }}>{s.v}</div>
                  <div className="card-meta" style={{ fontSize: 11 }}>{s.l}</div>
                </div>
              ))}
            </div>
          </section>
          ); })()}

          {/* ---------- Quality rings ---------- */}
          {(() => { const a = anim(); const rings = [
            { label: 'FAT', v: agg.avgFat, max: 10, d: agg.lAvgFat ? agg.avgFat - agg.lAvgFat : null, color: '#F2A93B', show: agg.avgFat ? agg.avgFat.toFixed(2) : '—' },
            { label: 'SNF', v: agg.avgSnf, max: 10, d: agg.lAvgSnf ? agg.avgSnf - agg.lAvgSnf : null, color: '#1FA391', show: agg.avgSnf ? agg.avgSnf.toFixed(2) : '—' },
            { label: L('Active', 'सक्रिय'), v: farmersCount ? agg.activeFarmers / farmersCount : 0, max: 1, d: agg.lastActive ? agg.activeFarmers - agg.lastActive : null, color: '#4F7BF0', show: farmersCount ? `${Math.round((agg.activeFarmers / farmersCount) * 100)}%` : '—' },
          ]; return (
          <section className={`bento-card ${a.className}`} style={a.style}>
            <h3 className="card-title">{L('Doodh ki quality', 'दूध की गुणवत्ता')}</h3>
            <p className="card-meta">{L('Is mahine ka ausat', 'इस महीने का औसत')}</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
              {rings.map((r) => (
                <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Ring value={r.v / r.max} size={46} stroke={6} color={r.color} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600 }}>{r.label}</div>
                    <div className="num" style={{ fontSize: 17, fontWeight: 800 }}>{r.show}</div>
                  </div>
                  {r.d == null ? <span className="pill pill-flat">—</span> : (
                    <span className={`pill ${Math.abs(r.d) < 0.005 ? 'pill-flat' : r.d > 0 ? 'pill-up' : 'pill-down'}`}>
                      {Math.abs(r.d) < 0.005 ? '0' : `${r.d > 0 ? '+' : ''}${r.label === L('Active', 'सक्रिय') ? Math.round(r.d) : r.d.toFixed(2)}`}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
          ); })()}

          {/* ---------- Heatmap ---------- */}
          {(() => { const a = anim(); return (
          <section className={`bento-card span-2 ${a.className}`} style={a.style}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <h3 className="card-title">{L('Collection calendar', 'संग्रह कैलेंडर')}</h3>
                <p className="card-meta">{L(`${heat.active} of ${dayOfMonth} din collection hua`, `${dayOfMonth} में से ${heat.active} दिन संग्रह हुआ`)} · {monthName(curMonth)}</p>
              </div>
              <span style={{ width: 38, height: 38, borderRadius: '50%', background: 'var(--brand-soft)', color: 'var(--brand-strong)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <CalendarDays size={17} />
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, marginTop: 14 }}>
              {(language === 'hi' ? ['सो', 'मं', 'बु', 'गु', 'शु', 'श', 'र'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S']).map((d, i) => (
                <div key={i} style={{ fontSize: 11, color: 'var(--muted)', textAlign: 'center', fontWeight: 700 }}>{d}</div>
              ))}
              {heat.cells.map((c, i) => {
                if (!c) return <div key={i} />;
                const level = heat.max ? c.qty / heat.max : 0;
                const isToday = c.day === dayOfMonth;
                return (
                  <div key={i} title={`${c.day}: ${fmtL(c.qty)} L`} style={{
                    aspectRatio: '1.6', borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 11.5, fontWeight: isToday ? 800 : 600,
                    background: c.future ? 'rgba(122,90,76,0.05)' : c.qty === 0 ? 'rgba(122,90,76,0.10)' : `rgba(238,106,77,${0.18 + level * 0.82})`,
                    color: !c.future && level > 0.55 ? '#fff' : c.future ? '#B8A69E' : 'var(--ink-2)',
                    outline: isToday ? '2px solid #1C1614' : 'none', outlineOffset: 1,
                  }}>{c.day}</div>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <span className="pill pill-up">{heat.active} {L('din entry', 'दिन एंट्री')}</span>
                <span className={`pill ${heat.missed ? 'pill-down' : 'pill-flat'}`}>{heat.missed} {L('din khali', 'दिन खाली')}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--muted)' }}>
                {L('Kam', 'कम')}
                {[0.2, 0.4, 0.6, 0.8, 1].map((l) => <span key={l} style={{ width: 12, height: 12, borderRadius: 4, background: `rgba(238,106,77,${0.18 + l * 0.82})` }} />)}
                {L('Zyada', 'ज़्यादा')}
              </div>
            </div>
          </section>
          ); })()}

          {/* ---------- Top farmers ---------- */}
          {(() => { const a = anim(); const rows = leaderTab === 'qty' ? leaders.qty : leaders.quality;
            const maxV = Math.max(...rows.map((r) => (leaderTab === 'qty' ? r.qty : r.avgFat + r.avgSnf)), 1);
            const medal = ['#E0A526', '#A7A9AD', '#C57B45']; return (
          <section className={`bento-card span-2 ${a.className}`} style={a.style}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Trophy size={18} color="#E0A526" /> {L('Top farmers', 'टॉप किसान')}</h3>
                <p className="card-meta">{monthName(selectedMonth)}</p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <div role="tablist" style={{ display: 'flex', background: 'rgba(122,90,76,0.10)', borderRadius: 999, padding: 3 }}>
                  {(['qty', 'quality'] as const).map((tab) => (
                    <button key={tab} role="tab" aria-selected={leaderTab === tab} onClick={() => setLeaderTab(tab)}
                      style={{ border: 'none', borderRadius: 999, padding: '6px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
                        background: leaderTab === tab ? '#fff' : 'transparent', color: leaderTab === tab ? 'var(--ink)' : 'var(--muted)',
                        boxShadow: leaderTab === tab ? 'var(--shadow-sm)' : 'none' }}>
                      {tab === 'qty' ? L('Matra', 'मात्रा') : L('Quality', 'गुणवत्ता')}
                    </button>
                  ))}
                </div>
                <select aria-label="Month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} style={{ padding: '6px 10px', fontSize: 12.5, borderRadius: 999 }}>
                  {monthOptions.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 14 }}>
              {rows.length === 0 && (
                <p className="card-meta" style={{ textAlign: 'center', padding: 24 }}>
                  {leaderTab === 'qty' ? L('Is mahine ka koi data nahi.', 'इस महीने का कोई डेटा नहीं।') : L('Quality ranking ke liye 5+ entries chahiye.', 'गुणवत्ता रैंकिंग के लिए 5+ एंट्री चाहिए।')}
                </p>
              )}
              {rows.map((r, i) => {
                const val = leaderTab === 'qty' ? r.qty : r.avgFat + r.avgSnf;
                const init = (r.name || r.code).split(' ').map((p: string) => p[0]).join('').slice(0, 2).toUpperCase();
                return (
                  <div key={r.code} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: 16, background: i < 3 ? 'rgba(255,255,255,0.6)' : 'transparent' }}>
                    <span className="num" style={{ width: 24, height: 24, borderRadius: '50%', fontSize: 11.5, fontWeight: 800, flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: i < 3 ? medal[i] : 'rgba(122,90,76,0.10)', color: i < 3 ? '#fff' : 'var(--ink-2)' }}>{i + 1}</span>
                    <span style={{ width: 34, height: 34, borderRadius: '50%', flexShrink: 0, background: `hsl(${(Number(r.code) * 47) % 360} 60% 88%)`,
                      color: `hsl(${(Number(r.code) * 47) % 360} 45% 30%)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800 }}>{init}</span>
                    <div style={{ minWidth: 0, width: '34%' }}>
                      <div title={r.name} style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</div>
                      <div className="card-meta" style={{ fontSize: 11.5 }}>#{r.code} · {r.count} {L('entries', 'एंट्री')}</div>
                    </div>
                    <div style={{ flex: 1, height: 8, borderRadius: 999, background: 'rgba(122,90,76,0.10)', overflow: 'hidden' }}>
                      <div style={{ width: `${(val / maxV) * 100}%`, height: '100%', borderRadius: 999, background: i < 3 ? 'linear-gradient(90deg, #F2A93B, #EE6A4D)' : '#D9B8AB' }} />
                    </div>
                    <div className="num" style={{ textAlign: 'right', minWidth: 74 }}>
                      {leaderTab === 'qty' ? (
                        <>
                          <div style={{ fontSize: 13.5, fontWeight: 800 }}>{fmtL(r.qty)} L</div>
                          <div style={{ fontSize: 11.5, color: '#1F7A43', fontWeight: 700 }}>{formatIndianCurrency(r.amount)}</div>
                        </>
                      ) : (
                        <>
                          <div style={{ fontSize: 13.5, fontWeight: 800 }}>{r.avgFat.toFixed(1)} / {r.avgSnf > 0 ? r.avgSnf.toFixed(1) : '—'}</div>
                          <div className="card-meta" style={{ fontSize: 11 }}>FAT / SNF</div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          ); })()}

          {/* ---------- Live feed ---------- */}
          {(() => { const a = anim(); return (
          <section className={`bento-card span-4 ${a.className}`} style={a.style}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <h3 className="card-title">{L('Taaza entries', 'ताज़ा एंट्री')}</h3>
                <p className="card-meta">{L('Sabse nayi milk collection', 'सबसे नई दूध एंट्री')}</p>
              </div>
              <span className="pill" style={{ background: '#FDE2E2', color: '#B42318', padding: '5px 11px' }}>
                <span className="live-dot" /> Live
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 8, marginTop: 14 }}>
              {recent.length === 0 && <p className="card-meta" style={{ padding: 20 }}>{L('Abhi koi entry nahi.', 'अभी कोई एंट्री नहीं।')}</p>}
              {recent.map((e) => {
                const eve = e.shift === 'Evening';
                const when = e.date === today ? L('Aaj', 'आज') : e.date === yesterday ? L('Kal', 'कल') : e.date.split('-').reverse().slice(0, 2).join('/');
                return (
                  <div key={`${e.date}-${e.shift}-${e.farmerCode}`} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 16, background: 'rgba(255,255,255,0.6)' }}>
                    <span style={{ width: 38, height: 38, borderRadius: 12, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: eve ? 'rgba(79,123,240,0.14)' : 'rgba(242,169,59,0.18)', color: eve ? '#3E66D6' : '#A8600A' }}>
                      {eve ? <Moon size={17} /> : <Sun size={17} />}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={e.farmerName}>
                        <b>{e.farmerName}</b> <span style={{ color: 'var(--muted)' }}>#{e.farmerCode}</span>
                      </div>
                      <div className="num" style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {e.qty.toFixed(1)} L · FAT {e.fat.toFixed(1)}{e.snf ? ` · SNF ${e.snf.toFixed(1)}` : ''} · ₹{e.rate.toFixed(2)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="num" style={{ fontSize: 13.5, fontWeight: 800, color: '#1F7A43' }}>{formatIndianCurrency(e.amount)}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{when} · {eve ? L('Shaam', 'शाम') : L('Subah', 'सुबह')}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          ); })()}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
