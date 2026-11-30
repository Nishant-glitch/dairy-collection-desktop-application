import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  LayoutDashboard, Users, Building2, FileText, Droplet, Wallet, Receipt, BarChart3,
  Settings, Crown, Snowflake, Calculator, BookOpen, MessageSquare, RotateCcw, HandCoins,
  ChevronLeft, Search, LogOut, CornerDownLeft,
} from 'lucide-react';
import { signOut } from 'firebase/auth';
import { ref, onValue } from 'firebase/database';
import { auth, database } from '../firebase/config';
import { useLanguage } from '../contexts/LanguageContext';
import { isAdmin, up } from '../utils/userDb';

interface SidebarProps {
  currentPage: string;
  onNavigate: (page: string) => void;
  isOpen: boolean;
  onClose: () => void;
}

type Item = { id: string; icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>; label: string };
type Group = { title: string; items: Item[] };

const COLLAPSE_KEY = 'dcs_sidebar_collapsed';

const readCollapsed = () => {
  try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
};

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const Sidebar: React.FC<SidebarProps> = ({ currentPage, onNavigate, isOpen, onClose }) => {
  const { t, language } = useLanguage();
  const L = (en: string, hi: string) => (language === 'hi' ? hi : en);

  // Mobile: fixed drawer portaled to <body> so `position: fixed` can never be
  // trapped by a transformed ancestor. Desktop: in-flow floating column.
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const [collapsed, setCollapsed] = useState(readCollapsed);
  const rail = collapsed && !isMobile;
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* storage off */ }
      return !c;
    });
  };

  const [dcsInfo, setDcsInfo] = useState<any>({});
  useEffect(() => {
    const unsub = onValue(ref(database, up('dcsInfo')), (snap) => setDcsInfo(snap.exists() ? snap.val() : {}));
    return () => unsub();
  }, []);

  const groups: Group[] = useMemo(() => {
    const g: Group[] = [
      {
        title: L('Main', 'मुख्य'),
        items: [
          { id: 'dashboard', icon: LayoutDashboard, label: t('dashboard') },
          { id: 'milk-collection', icon: Droplet, label: t('milkCollection') },
          { id: 'bmc-entry', icon: Snowflake, label: t('bmcEntry') },
          { id: 'rate-calculator', icon: Calculator, label: 'Rate Calculator' },
        ],
      },
      {
        title: L('Masters', 'मास्टर'),
        items: [
          { id: 'dcs-master', icon: Building2, label: t('dcsMaster') },
          { id: 'farmer-master', icon: Users, label: t('farmerMaster') },
          { id: 'rate-chart', icon: FileText, label: t('rateChart') },
          { id: 'bmc-master', icon: Snowflake, label: t('bmcMaster') },
        ],
      },
      {
        title: L('Accounts', 'हिसाब'),
        items: [
          { id: 'deductions', icon: Wallet, label: t('deductions') },
          { id: 'farmer-repayments', icon: HandCoins, label: 'Repayments' },
          { id: 'payment-register', icon: Receipt, label: t('paymentRegister') },
          { id: 'cash-book', icon: BookOpen, label: 'Cash Book' },
          { id: 'reports', icon: BarChart3, label: t('reports') },
        ],
      },
      {
        title: L('System', 'सिस्टम'),
        items: [{ id: 'settings', icon: Settings, label: t('settings') }],
      },
    ];
    if (isAdmin()) {
      g.push({
        title: 'Admin',
        items: [
          { id: 'admin-subscriptions', icon: Crown, label: 'Subscriptions' },
          { id: 'admin-whatsapp', icon: MessageSquare, label: 'WhatsApp Wallet' },
          { id: 'admin-recover-balances', icon: RotateCcw, label: 'Recover Balances' },
        ],
      });
    }
    return g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  const allItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const go = (id: string) => { onNavigate(id); onClose(); };

  // ---------- Command palette (Ctrl/⌘ + /) ----------
  // Ctrl+K is already the Farmer Lookup shortcut clerks use, so the page
  // palette lives on Ctrl+/ instead.
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Typewriter placeholder cycling through page names.
  const suggestions = useMemo(
    () => [t('milkCollection'), t('paymentRegister'), t('farmerMaster'), 'Cash Book', t('reports')],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [language]
  );
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (rail || prefersReducedMotion()) { setTyped(suggestions[0]); return; }
    let i = 0, ch = 0, deleting = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const word = suggestions[i % suggestions.length];
      if (!deleting) {
        ch++;
        setTyped(word.slice(0, ch));
        if (ch >= word.length) { deleting = true; timer = setTimeout(tick, 1600); return; }
      } else {
        ch--;
        setTyped(word.slice(0, ch));
        if (ch <= 0) { deleting = false; i++; }
      }
      timer = setTimeout(tick, deleting ? 40 : 85);
    };
    timer = setTimeout(tick, 400);
    return () => clearTimeout(timer);
  }, [suggestions, rail]);

  const user = auth.currentUser;
  const userName = user?.displayName || 'User';
  const initials = userName.split(' ').map((p: string) => p[0]).join('').slice(0, 2).toUpperCase();

  const handleLogout = async () => {
    if (!confirm(L('Logout karein?', 'लॉगआउट करें?'))) return;
    await signOut(auth);
    window.location.reload();
  };

  const sidebar = (
    <aside
      className={`sidebar glass-chrome ${isOpen ? 'open' : ''}`}
      aria-label="Main navigation"
      style={{
        width: rail ? 78 : 248,
        borderRadius: 'var(--r-xl)',
        padding: rail ? '16px 10px' : '16px 14px',
        display: 'flex', flexDirection: 'column', gap: 14,
        position: isMobile ? 'fixed' : 'relative',
        transition: 'width .22s ease',
      }}
    >
      {/* Logo + society */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, justifyContent: rail ? 'center' : 'flex-start', flexDirection: rail ? 'column' : 'row' }}>
        <img
          src="/pwa-192x192.png" alt="DCS Pro"
          style={{ width: 42, height: 42, borderRadius: 14, boxShadow: '0 6px 16px rgba(60,30,20,0.18)', flexShrink: 0 }}
        />
        {!rail && (
          <div style={{ minWidth: 0 }}>
            <div title={dcsInfo.name || 'DCS Pro'} style={{ fontWeight: 800, fontSize: 13.5, lineHeight: 1.2, color: 'var(--ink)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', wordBreak: 'break-word' }}>
              {dcsInfo.name || 'DCS Pro'}
            </div>
            <div title={dcsInfo.phone ? `Ph: ${dcsInfo.phone}` : undefined} style={{ fontSize: 11.5, marginTop: 2, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {dcsInfo.code ? `Code ${dcsInfo.code}` : 'Dairy Collection'}
            </div>
          </div>
        )}
        {/* Collapse toggle — inside the card so it never overlaps the top bar */}
        <button
          className="sidebar-collapse-btn"
          onClick={toggleCollapsed}
          aria-label={rail ? 'Sidebar kholo' : 'Sidebar chhota karo'}
          title={rail ? 'Sidebar kholo' : 'Sidebar chhota karo'}
          style={{
            marginLeft: rail ? 0 : 'auto', width: 30, height: 30, minHeight: 30, borderRadius: '50%', flexShrink: 0,
            background: 'rgba(255,255,255,0.8)', border: '1px solid var(--line)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            color: 'var(--ink-2)',
          }}
        >
          <ChevronLeft size={16} style={{ transform: rail ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
        </button>
      </div>

      {/* Search pill → command palette */}
      <button
        onClick={() => setPaletteOpen(true)}
        aria-label="Page dhundho (Ctrl+/)"
        style={{
          display: 'flex', alignItems: 'center', gap: 10, width: '100%',
          padding: rail ? '10px' : '9px 10px 9px 9px', borderRadius: 999,
          background: 'rgba(255,255,255,0.75)', border: '1px solid var(--glass-border)',
          boxShadow: 'var(--glass-hi)', cursor: 'pointer', justifyContent: rail ? 'center' : 'flex-start',
        }}
      >
        <span aria-hidden style={{
          width: 24, height: 24, borderRadius: '50%', flexShrink: 0,
          background: 'radial-gradient(circle at 30% 30%, #FFD3B8, #EE6A4D 55%, #C2452D)',
          boxShadow: '0 0 12px rgba(238,106,77,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Search size={12} color="#fff" />
        </span>
        {!rail && (
          <>
            <span style={{ flex: 1, textAlign: 'left', fontSize: 13, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden' }}>
              {typed}<span style={{ opacity: 0.5 }}>|</span>
            </span>
            <kbd style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', background: 'rgba(122,90,76,0.10)', borderRadius: 6, padding: '2px 6px', fontFamily: 'inherit' }}>
              Ctrl /
            </kbd>
          </>
        )}
      </button>

      {/* Nav groups */}
      <nav style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto', flex: 1, minHeight: 0, margin: '0 -4px', padding: '0 4px' }}>
        {groups.map((g) => (
          <div key={g.title}>
            {!rail ? (
              <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1.2, color: 'var(--muted)', textTransform: 'uppercase', padding: '0 10px 6px' }}>
                {g.title}
              </div>
            ) : (
              <div style={{ height: 1, background: 'var(--line)', margin: '2px 8px 8px' }} />
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {g.items.map((item) => {
                const Icon = item.icon;
                const active = currentPage === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => go(item.id)}
                    title={rail ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 11,
                      justifyContent: rail ? 'center' : 'flex-start',
                      padding: rail ? '10px' : '9px 12px', borderRadius: 999, minHeight: 40,
                      background: active ? '#fff' : 'transparent',
                      boxShadow: active ? '0 4px 14px rgba(60,30,20,0.10)' : 'none',
                      border: 'none',
                      color: active ? 'var(--ink)' : 'var(--ink-2)',
                      fontWeight: active ? 700 : 500, fontSize: 13.5,
                      cursor: 'pointer', textAlign: 'left', width: '100%',
                      transition: 'background .15s, color .15s',
                    }}
                    onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = 'rgba(255,255,255,0.5)'; }}
                    onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = 'transparent'; }}
                  >
                    <Icon size={17} style={{ color: active ? 'var(--brand)' : 'inherit', flexShrink: 0 }} />
                    {!rail && <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User card */}
      <div style={{ height: 1, background: 'var(--line)' }} />
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: rail ? 0 : '8px 8px 8px 8px',
        borderRadius: 18, background: rail ? 'transparent' : 'rgba(255,255,255,0.55)',
        flexDirection: rail ? 'column' : 'row',
      }}>
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <div style={{
            width: 36, height: 36, borderRadius: '50%',
            background: 'linear-gradient(135deg, #F2A93B, #EE6A4D)', color: '#fff',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13,
          }}>{initials}</div>
          <span style={{ position: 'absolute', right: 0, bottom: 0, width: 10, height: 10, borderRadius: '50%', background: 'var(--success)', border: '2px solid #fff' }} />
        </div>
        {!rail && (
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{userName}</span>
              {isAdmin() && <span className="badge-3d" style={{ padding: '1px 7px', fontSize: 9.5 }}>ADMIN</span>}
            </div>
            <div title={user?.email || ''} style={{ fontSize: 11, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {user?.email}
            </div>
          </div>
        )}
        <button
          onClick={handleLogout}
          aria-label={t('logout')}
          title={t('logout')}
          style={{
            width: 32, height: 32, minHeight: 32, borderRadius: '50%', border: '1px solid var(--line)',
            background: '#fff', color: 'var(--red)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', flexShrink: 0,
          }}
        >
          <LogOut size={14} />
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {isMobile ? createPortal(sidebar, document.body) : sidebar}
      {paletteOpen && createPortal(
        <CommandPalette
          items={allItems}
          currentPage={currentPage}
          placeholder={L('Page ka naam likhein…', 'पेज का नाम लिखें…')}
          onPick={(id) => { setPaletteOpen(false); go(id); }}
          onClose={() => setPaletteOpen(false)}
        />,
        document.body
      )}
    </>
  );
};

// -------- Command palette --------
const CommandPalette: React.FC<{
  items: Item[];
  currentPage: string;
  placeholder: string;
  onPick: (id: string) => void;
  onClose: () => void;
}> = ({ items, currentPage, placeholder, onPick, onClose }) => {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? items.filter((i) => i.label.toLowerCase().includes(s) || i.id.includes(s)) : items;
  }, [q, items]);
  useEffect(() => setIdx(0), [q]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && results[idx]) { e.preventDefault(); onPick(results[idx].id); }
  };

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(40,22,16,0.28)', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', paddingTop: '12vh' }}
    >
      <div
        role="dialog" aria-modal="true" aria-label="Command palette"
        className="glass-chrome"
        style={{ width: 'min(560px, 92vw)', borderRadius: 24, padding: 10, animation: 'paletteIn .16s ease', background: 'rgba(255,250,246,0.92)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: '1px solid var(--line)' }}>
          <Search size={18} color="var(--muted)" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder={placeholder}
            aria-label="Search pages"
            style={{ flex: 1, border: 'none', background: 'transparent', fontSize: 16, color: 'var(--ink)', padding: '8px 0' }}
          />
          <kbd style={{ fontSize: 11, color: 'var(--muted)', background: 'rgba(122,90,76,0.10)', borderRadius: 6, padding: '2px 6px', fontFamily: 'inherit' }}>Esc</kbd>
        </div>
        <div role="listbox" style={{ maxHeight: 360, overflowY: 'auto', padding: '8px 2px 2px' }}>
          {results.length === 0 && (
            <div style={{ padding: 18, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>Koi page nahi mila</div>
          )}
          {results.map((r, i) => {
            const Icon = r.icon;
            const sel = i === idx;
            return (
              <button
                key={r.id}
                role="option"
                aria-selected={sel}
                onMouseEnter={() => setIdx(i)}
                onClick={() => onPick(r.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '10px 12px',
                  borderRadius: 14, border: 'none', cursor: 'pointer', textAlign: 'left',
                  background: sel ? '#fff' : 'transparent', boxShadow: sel ? 'var(--shadow-sm)' : 'none',
                  color: 'var(--ink)', fontSize: 14, fontWeight: sel ? 700 : 500,
                }}
              >
                <span style={{ width: 30, height: 30, borderRadius: 10, background: 'var(--brand-soft)', color: 'var(--brand-strong)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon size={15} />
                </span>
                <span style={{ flex: 1 }}>{r.label}</span>
                {r.id === currentPage && <span className="pill pill-flat">Abhi yahan</span>}
                {sel && <CornerDownLeft size={14} color="var(--muted)" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
