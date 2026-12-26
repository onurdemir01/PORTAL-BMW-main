// src/components/layout/Masthead.tsx — PatternFly Masthead (OpenShift Console ust bandi).
//
// Yapi (soldan saga): nav toggle | logo + urun adi | AYIRICI | ... | araclar (arama,
// tema, kullanici menusu). Renk/olculer index.css'teki --masthead-*/--nav-* token'larindan
// gelir.
//
// TEMAYI IZLER (2026-08-28): PF6'da masthead artik sabit siyah DEGIL, tema ile birlikte
// degisir (acik #f2f2f2, koyu #151515 — masthead.css: background--color--secondary).
// Bu yuzden buradaki sabit renkler (text-white, #b8bbbe, #3c3f42, #4f5255) token'a
// cevrildi; kalsalardi acik temada beyaz uzerine beyaz metin cikardi.
import React, { useContext, useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Bars3Icon,
  MagnifyingGlassIcon,
  SunIcon,
  MoonIcon,
  ArrowRightOnRectangleIcon,
  ShieldCheckIcon,
  ChevronDownIcon,
  UserCircleIcon,
  ExclamationTriangleIcon,
  EyeIcon
} from '@heroicons/react/24/outline';
import { AuthContext } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { prefsApi } from '@/api/prefsApi';
import { CSV_SEPARATOR_PREF, csvSeparator, type CsvSeparator } from '@/utils/csv';
import { PortalLogo } from '@/components/common/PortalLogo';
import { NoelLogo } from '@/components/layout/NoelSapkasi';
import { Modal } from '@/components/common/Modal';
import OturumListesi from '@/components/oturum/OturumListesi';
import { okJson } from '@/api/http';
import { hareketiAyarla, hareketTercihi } from '@/utils/hareket';
import { isBildirimiAcik, isBildirimiAyarla, isBildirimiVar } from '@/utils/isBildirimi';

/** Kar tanesi ikonu (heroicons'ta yok): alti kollu, currentColor cizgi. */
function KarTanesiIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7" />
      <path d="m9.5 3.5 2.5 2 2.5-2M9.5 20.5l2.5-2 2.5 2M4 10.2l3.2-.5-1.1-3M20 13.8l-3.2.5 1.1 3M4 13.8l3.2.5-1.1 3M20 10.2l-3.2-.5 1.1-3" />
    </svg>
  );
}

/** Kullanıcı menüsündeki bu tarayıcıya ait iki seçenek. */
function CihazTercihleri() {
  const [az, setAz] = useState(hareketTercihi);
  const [bildirim, setBildirim] = useState(isBildirimiAcik);
  const [not, setNot] = useState('');
  return (
    <div className="px-4 py-2 space-y-1.5" style={{ borderTop: '1px solid var(--border)' }}>
      <label className="flex items-center gap-2 text-[0.75rem] cursor-pointer">
        <input
          type="checkbox"
          checked={az}
          onChange={(e) => {
            setAz(e.target.checked);
            hareketiAyarla(e.target.checked);
          }}
        />
        <span>Hareketi azalt</span>
      </label>
      {isBildirimiVar() && (
        <label className="flex items-center gap-2 text-[0.75rem] cursor-pointer">
          <input
            type="checkbox"
            checked={bildirim}
            onChange={(e) => {
              const ac = e.target.checked;
              void isBildirimiAyarla(ac).then((acik) => {
                setBildirim(acik);
                setNot(ac && !acik ? 'Tarayıcı bildirime izin vermedi.' : '');
              });
            }}
          />
          <span>İş bitince tarayıcı bildirimi</span>
        </label>
      )}
      {not && (
        <p role="alert" className="text-[0.75rem]" style={{ color: 'var(--status-warning-text)' }}>
          {not}
        </p>
      )}
    </div>
  );
}

interface Props {
  onToggleNav: () => void;
}

export default function Masthead({ onToggleNav }: Readonly<Props>) {
  const { user, logout } = useContext(AuthContext);
  const { theme, toggleTheme, renkKoru, setRenkKoru, noel, kar, setKar } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [oturumlarAcik, setOturumlarAcik] = useState(false);
  // Sunucudaki tercih acilista ASENKRON dolar. Ilk deger onbellekten okunur
  // (dolmussa dogru, dolmamissa varsayilan) ve asagidaki effect dolduktan
  // sonra tazeler — yoksa menu her zaman varsayilani gosterirdi.
  //
  // NOT: indirilen DOSYA bundan etkilenmez; `toCsv` ayiriciyi CAGRI ANINDA
  // okur, yani onbellek o ana kadar dolmustur.
  const [csvAyirici, setCsvAyirici] = useState<CsvSeparator>(csvSeparator());
  const menuRef = useRef<HTMLDivElement>(null);
  const menuDugmesiRef = useRef<HTMLButtonElement>(null);

  // ADMIN: KENDI tetiklemelerinde Smart onayini atla (2026-10-08). Kullanici: "Admin'ler istedigi
  // zaman sadece kendi tetiklemelerinde Smart onayini kapatabilsin; deneme yapacagimiz zaman
  // tekrar acip akisi test edebiliyor olalim." Kapaliyken (atla=true) ustte SUREKLI uyari durur -
  // unutulup production islerin onaysiz kosmasi gorunmez kalmasin. Kapsam: server/ansible/admin-smart-atla.cjs.
  const adminMi = user?.role === 'Admin';
  const [smartAtla, setSmartAtla] = useState<boolean | null>(null);
  useEffect(() => {
    if (!adminMi) {
      return;
    }
    let alive = true;
    fetch('/api/auth/smart-atla', { credentials: 'include' })
      .then((r) => okJson<{ ok: boolean; atla: boolean }>(r))
      .then((d) => {
        if (alive) {
          setSmartAtla(!!d.atla);
        }
      })
      .catch(() => {
        if (alive) {
          setSmartAtla(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [adminMi]);
  const smartAtlaDegistir = async (atla: boolean) => {
    try {
      const r = await fetch('/api/auth/smart-atla', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ atla })
      });
      const d = await okJson<{ ok: boolean; atla: boolean }>(r);
      setSmartAtla(!!d.atla);
    } catch {
      /* kaydedilemedi: durum degismez, anahtar eski degerinde kalir */
    }
  };

  const displayName = user?.displayName || user?.username || '?';
  const initial = displayName[0]?.toUpperCase() ?? '?';

  useEffect(() => {
    let alive = true;
    prefsApi
      .getAll()
      .then(() => {
        if (alive) {
          setCsvAyirici(csvSeparator());
        }
      })
      .catch(() => {
        /* tercih okunamadi → varsayilan kalir */
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // ESC menuyu kapatir ve odagi dugmeye geri verir (2026-10-07). Menu yalnizca DISARI
  // tiklaninca kapaniyordu: klavyeyle acan kullanici kapatamiyor, acik menu komut paletinin
  // ve sag kenardaki Taleplerim sekmesinin ustunde kaliyordu.
  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') {
        return;
      }
      setMenuOpen(false);
      menuDugmesiRef.current?.focus();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  // Ctrl+K komut paletini acan mevcut global kisayolu tetikler. Kisayol etiketi isletim sistemine
  // gore (Mac'te Cmd); useCommandPalette ikisini de dinler.
  const kisayol =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
      ? '⌘K'
      : 'Ctrl K';
  const openSearch = () =>
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })
    );

  return (
    <header className="pf-masthead">
      <button className="pf-masthead-btn" onClick={onToggleNav} aria-label="Navigasyonu aç/kapat">
        <Bars3Icon className="h-5 w-5" />
      </button>

      {/* MARKA BLOGU. Logo 28px -> 36px (PF6 masthead__logo--MaxHeight = 38px, sinir
          icinde) ve saginda ince bir dikey AYIRICI var (OpenShift Console deseni):
          marka alani arac ikonlarindan gorsel olarak ayrisir, logo kalabalikta
          kaybolmaz. */}
      <NavLink to="/dashboard" className="flex items-center gap-2.5 pl-1 pr-4 no-underline">
        <NoelLogo>
          <PortalLogo className="h-9 w-9" />
        </NoelLogo>
        <span
          className="hidden sm:block text-[1.0625rem]"
          style={{ fontFamily: 'var(--font-display)', fontWeight: 500, color: 'var(--nav-text)' }}
        >
          BMW <span style={{ color: 'var(--nav-text-muted)' }}>Portal</span>
        </span>
      </NavLink>
      <span
        aria-hidden="true"
        className="hidden sm:block h-8 w-px"
        style={{ background: 'var(--masthead-border)' }}
      />

      <div className="flex-1" />

      <div className="flex items-center">
        {/* Genis ekranda kutu gorunumlu arama (kisayol etiketiyle), dar ekranda ikon. Gizleme
            sarmalayicida: `.pf-masthead-btn` / `.pf-masthead-ara` katmansiz, utility'yi ezerdi. */}
        <span className="hidden md:inline-flex">
          <button
            type="button"
            className="pf-masthead-ara"
            onClick={openSearch}
            aria-label={`Ara (${kisayol})`}
          >
            <MagnifyingGlassIcon className="h-4 w-4" aria-hidden="true" />
            <span>Ara…</span>
            <kbd>{kisayol}</kbd>
          </button>
        </span>
        <span className="inline-flex md:hidden">
          <button
            className="pf-masthead-btn"
            onClick={openSearch}
            aria-label={`Ara (${kisayol})`}
            title={`Ara (${kisayol})`}
          >
            <MagnifyingGlassIcon className="h-5 w-5" />
          </button>
        </span>

        <button
          className="pf-masthead-btn"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}
          title={theme === 'dark' ? 'Açık tema' : 'Koyu tema'}
        >
          {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
        </button>

        {/* RENK KORLUGU MODU (2026-11-17, kullanici: "ekipteki renk koru arkadasimiz kirmizilari goremiyor"): kirmizi/yesil
            yerine turuncu/mavi (index.css [data-renk="cvd"]). Acikken dugme vurgulu; ekran okuyucuya aria-pressed. */}
        <button
          className="pf-masthead-btn"
          onClick={() => setRenkKoru(!renkKoru)}
          aria-pressed={renkKoru}
          aria-label={renkKoru ? 'Renk körü modunu kapat' : 'Renk körü modunu aç'}
          title={
            renkKoru
              ? 'Renk körü modu açık (kırmızı/yeşil yerine turuncu/mavi)'
              : 'Renk körü modu (kırmızı/yeşil yerine turuncu/mavi)'
          }
          data-testid="renk-koru-dugme"
          style={
            renkKoru
              ? { color: 'var(--accent)', boxShadow: 'inset 0 -2px 0 var(--accent)' }
              : undefined
          }
        >
          <EyeIcon className="h-5 w-5" />
        </button>

        {/* KAR YAGISI (2026-12-16, yalniz Noel sezonu 15 Aralik - 6 Ocak): ust banttan ac / kapat. Kar kendisi
            layouts/AppLayout.tsx'teki KarYagisi katmaninda; tercih bmw-kar (yerel + sunucu). */}
        {noel && (
          <button
            className="pf-masthead-btn"
            onClick={() => setKar(!kar)}
            aria-pressed={kar}
            aria-label={kar ? 'Kar yağışını kapat' : 'Kar yağışını aç'}
            title={kar ? 'Kar yağışını kapat' : 'Kar yağışını aç'}
            data-testid="kar-dugme"
            style={
              kar
                ? { color: 'var(--accent)', boxShadow: 'inset 0 -2px 0 var(--accent)' }
                : undefined
            }
          >
            <KarTanesiIcon className="h-5 w-5" />
          </button>
        )}

        {adminMi && smartAtla && (
          <button
            onClick={() => setMenuOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 mr-2 rounded-full text-[0.75rem] font-semibold"
            style={{
              color: 'var(--status-warning-text)',
              background: 'var(--status-warning-bg)',
              border: '1px solid var(--status-warning)'
            }}
            title="Sizin tetiklediğiniz işlerde Smart onayı istenmiyor (diğer kullanıcılar etkilenmez). Kapatmak için kullanıcı menüsü."
          >
            <ExclamationTriangleIcon className="h-4 w-4" /> Smart onayı kapalı (yalnız siz)
          </button>
        )}

        {/* Kullanici menusu — PF masthead dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            ref={menuDugmesiRef}
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-2 h-10 px-3 text-[0.875rem] transition-colors hover:bg-[var(--nav-hover-bg)]"
            style={{ color: 'var(--nav-text)', borderRadius: 'var(--radius-sm)' }}
            aria-expanded={menuOpen}
            aria-haspopup="true"
            aria-controls="kullanici-menusu"
          >
            {user?.photoUrl ? (
              <img src={user.photoUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
            ) : (
              <span
                className="h-6 w-6 rounded-full text-[0.6875rem] flex items-center justify-center"
                style={{ background: 'var(--accent)', color: 'var(--text-on-accent)' }}
              >
                {initial}
              </span>
            )}
            <span className="hidden md:inline max-w-[11rem] truncate" title={displayName}>
              {displayName}
            </span>
            <ChevronDownIcon className="h-3.5 w-3.5 opacity-70" />
          </button>

          {menuOpen && (
            <div
              id="kullanici-menusu"
              aria-label="Kullanıcı menüsü"
              className="absolute right-0 top-full min-w-[16rem] py-1 z-50"
              style={{
                background: 'var(--bg-surface)',
                boxShadow: 'var(--shadow-lg)',
                border: '1px solid var(--border)'
              }}
            >
              <div className="px-4 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
                <p className="text-[0.875rem] font-bold" style={{ color: 'var(--text-primary)' }}>
                  {displayName}
                </p>
                <p className="text-[0.75rem]" style={{ color: 'var(--text-muted)' }}>
                  {user?.role}
                </p>
              </div>
              <NavLink
                to="/duty-roster"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2 px-4 py-2 text-[0.875rem] no-underline hover:bg-[var(--bg-elevated)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <UserCircleIcon className="h-4 w-4" /> Nöbet listesi
              </NavLink>
              {/* ── CSV AYIRICI ─────────────────────────────────────────────
                  Portalda ayirici ikiye bolunmustu (`denetim/` icinde bile 6
                  ekran virgul, 5 ekran noktali virgul). Birini secip hepsini
                  ona cevirmek KULLANICININ INDIRDIGI DOSYANIN bicimini
                  degistirmek olurdu ve iki mesru ihtiyac var: Turkce Excel `;`
                  bekler, bir script'e besleyen RFC 4180 virgulunu ister.
                  Bu yuzden KULLANICI BASINA bir tercih. */}
              <div className="px-4 py-2" style={{ borderTop: '1px solid var(--border)' }}>
                <label
                  className="flex items-center justify-between gap-2 text-[0.75rem]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span className="whitespace-nowrap">CSV ayırıcı</span>
                  <select
                    value={csvAyirici}
                    onChange={(e) => {
                      const v = e.target.value as CsvSeparator;
                      setCsvAyirici(v);
                      // Fire-and-forget: tercih yazilamazsa CSV yine calisir,
                      // yalnizca varsayilana duser.
                      prefsApi.set({ [CSV_SEPARATOR_PREF]: v }).catch(() => {});
                    }}
                    className="rounded border px-1.5 py-0.5 text-[0.75rem]"
                    style={{
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      borderColor: 'var(--border)'
                    }}
                  >
                    <option value=";">noktalı virgül ( ; ) — Excel</option>
                    <option value=",">virgül ( , ) — RFC 4180</option>
                  </select>
                </label>
              </div>
              <CihazTercihleri />
              {adminMi && (
                <div className="px-4 py-2" style={{ borderTop: '1px solid var(--border)' }}>
                  <label
                    className="flex items-start gap-2 text-[0.75rem] cursor-pointer"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={smartAtla === false}
                      disabled={smartAtla === null}
                      onChange={(e) => smartAtlaDegistir(!e.target.checked)}
                    />
                    {/* Baslik etiketin ikinci duzeyinde (Sonar S6853: ic ice uc duzeyde ad okunmuyor). */}
                    <span className="font-semibold">
                      <span>Smart onayı (tetiklemelerim)</span>
                      <span
                        className="block font-normal"
                        style={{
                          color: smartAtla ? 'var(--status-warning-text)' : 'var(--text-muted)'
                        }}
                      >
                        {smartAtla === null
                          ? 'durum okunamadı — onay istenir'
                          : smartAtla
                            ? 'KAPALI — başlattığınız işler onaysız çalışır (denetime yazılır)'
                            : 'açık — işleriniz normal onay akışından geçer'}
                      </span>
                    </span>
                  </label>
                </div>
              )}
              <button
                onClick={() => {
                  setMenuOpen(false);
                  setOturumlarAcik(true);
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-left text-[0.875rem] hover:bg-[var(--bg-elevated)]"
                style={{ color: 'var(--text-primary)', borderTop: '1px solid var(--border)' }}
              >
                <ShieldCheckIcon className="h-4 w-4" /> Aktif oturumlarım
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false);
                  logout();
                }}
                className="flex w-full items-center gap-2 px-4 py-2 text-left text-[0.875rem] hover:bg-[var(--bg-elevated)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <ArrowRightOnRectangleIcon className="h-4 w-4" /> Oturumu kapat
              </button>
            </div>
          )}
        </div>
      </div>
      <Modal
        open={oturumlarAcik}
        onClose={() => setOturumlarAcik(false)}
        title="Aktif oturumlarım"
        icon={ShieldCheckIcon}
        size="xl"
      >
        {oturumlarAcik && <OturumListesi />}
      </Modal>
    </header>
  );
}
