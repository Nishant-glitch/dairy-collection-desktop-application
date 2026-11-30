import React, { useState, useEffect } from 'react';
import { Globe, Menu, Wifi, WifiOff, Loader2, CheckCircle2 } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useConnection } from '../hooks/useConnection';
import { SYNC_STATUS, SYNCED } from '../services/syncService';
import { getQueueCount } from '../services/offlineQueue';
import FarmerLookup from './FarmerLookup';
import CalculatorWidget from './CalculatorWidget';
import ZoomControls from './ZoomControls';
import Notepad from './Notepad';

interface NavbarProps {
  onMenuToggle: () => void;
  onNavigate?: (page: string) => void;
}

const Navbar: React.FC<NavbarProps> = ({ onMenuToggle, onNavigate }) => {
  const { language, setLanguage } = useLanguage();
  const [currentTime, setCurrentTime] = useState(new Date());
  const online = useConnection();
  // Offline-sync state (from syncService, via window events).
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncedToast, setSyncedToast] = useState<{ show: boolean; count: number }>({ show: false, count: 0 });

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, []);

  // Live pending-count + syncing status, plus a "N synced" toast.
  useEffect(() => {
    getQueueCount().then(setPendingCount).catch(() => {});

    const onStatus = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (typeof d.pendingCount === 'number') setPendingCount(d.pendingCount);
      setSyncing(!!d.syncing);
    };
    const onSynced = (e: Event) => {
      const count = (e as CustomEvent).detail?.count || 0;
      if (count <= 0) return;
      setSyncedToast({ show: true, count });
      setTimeout(() => setSyncedToast({ show: false, count }), 4000);
    };

    window.addEventListener(SYNC_STATUS, onStatus);
    window.addEventListener(SYNCED, onSynced);
    return () => {
      window.removeEventListener(SYNC_STATUS, onStatus);
      window.removeEventListener(SYNCED, onSynced);
    };
  }, []);

  const toggleLanguage = () => {
    setLanguage(language === 'en' ? 'hi' : 'en');
  };

  return (
    <>
    {/* Toast: "N offline entries synced ✅" when a sync pass completes. */}
    {syncedToast.show && (
      <div
        style={{
          position: 'fixed', top: 68, left: '50%', transform: 'translateX(-50%)', zIndex: 200,
          display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 12,
          background: 'var(--success)', color: '#fff', fontSize: 13, fontWeight: 800,
          boxShadow: '0 12px 30px rgba(0,0,0,0.25)', whiteSpace: 'nowrap',
        }}
      >
        <CheckCircle2 size={16} /> {syncedToast.count} offline {syncedToast.count === 1 ? 'entry' : 'entries'} synced ✅
      </div>
    )}
    <nav
      className="navbar glass-chrome"
      style={{
        position: 'sticky', top: 0, zIndex: 100,
        borderRadius: 'var(--r-lg)',
        padding: '0 14px 0 18px',
        height: '60px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
      }}
    >
      {/* Left: hamburger + logo on mobile, live date/time on desktop */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <button
          onClick={onMenuToggle}
          className="hamburger hidden"
          aria-label="Menu kholo"
          style={{
            background: 'rgba(255,255,255,0.7)', border: '1px solid var(--glass-border)', color: 'var(--ink)',
            cursor: 'pointer', width: 40, height: 40, borderRadius: '50%', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Menu size={20} />
        </button>
        <img src="/pwa-192x192.png" alt="DCS Pro" className="md:hidden" style={{ width: 32, height: 32, borderRadius: 10 }} />
        <div className="hidden md:flex" style={{ flexDirection: 'column', lineHeight: 1.2 }}>
          <span style={{ color: 'var(--ink)', fontSize: 13.5, fontWeight: 700 }}>
            {currentTime.toLocaleDateString(language === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
          <span className="num" style={{ color: 'var(--muted)', fontSize: 12 }}>
            {currentTime.toLocaleTimeString('en-IN')}
          </span>
        </div>
      </div>

      {/* Right side */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {/* Online / offline + sync indicator */}
        {(() => {
          let icon = <Wifi size={13} />;
          let label = 'Online';
          let fg = '#1F7A43', bg = 'var(--success-soft)', bd = 'rgba(47,158,91,0.35)';
          let title = 'Online — sab entries synced hain';
          let pulse = true;

          if (!online) {
            icon = <WifiOff size={13} />;
            label = pendingCount > 0 ? `Offline — ${pendingCount} pending` : 'Offline';
            fg = '#B42318'; bg = '#FDE2E2'; bd = 'rgba(224,68,68,0.4)';
            title = 'Offline — entries local pe safe hain, internet aane par apne aap sync hongi';
            pulse = false;
          } else if (syncing) {
            icon = <Loader2 size={13} className="animate-spin" />;
            label = `Syncing… ${pendingCount} left`;
            fg = '#8A5208'; bg = '#FCEFD9'; bd = 'rgba(194,122,18,0.4)';
            title = 'Pending entries sync ho rahi hain…';
          } else if (pendingCount > 0) {
            label = `${pendingCount} pending`;
            fg = '#8A5208'; bg = '#FCEFD9'; bd = 'rgba(194,122,18,0.4)';
            title = 'Online — pending entries sync hone waali hain';
          }

          return (
            <div
              title={title}
              role="status"
              style={{
                display: 'flex', alignItems: 'center', gap: 7, padding: '6px 12px', borderRadius: 999,
                background: bg, border: `1px solid ${bd}`, color: fg,
                fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
              }}
            >
              {pulse ? <span className="live-dot" style={{ width: 7, height: 7 }} /> : icon}
              <span className="hidden md:inline">{label}</span>
              {pendingCount > 0 && <span className="md:hidden">{pendingCount}</span>}
            </div>
          );
        })()}

        {/* Quick tools: zoom + farmer lookup + calculator + notepad (every page) */}
        <ZoomControls />
        <FarmerLookup onNavigate={onNavigate} />
        <CalculatorWidget />
        <Notepad />

        <button
          onClick={toggleLanguage}
          className="btn-ghost"
          aria-label="Language badlo"
          style={{ padding: '7px 12px', fontSize: 12 }}
        >
          <Globe size={14} />
          {language === 'en' ? 'EN' : 'हि'}
        </button>
      </div>
    </nav>
    </>
  );
};

export default Navbar;
