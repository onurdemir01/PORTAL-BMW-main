// src/components/layout/NoelSapkasi.tsx — Noel sezonunda logonun üstünde Noel Baba şapkası (2026-12-16).
//
// Kullanıcı: "BMW Portal yazısı veya simgesinin üzerinde de noel baba şapkası olsun". Şapka logonun sol üst
// köşesine eğik oturur; yalnız Noel sezonunda (utils/noel.ts) çizilir, sezon dışında logo birebir eskisi gibi.
// Üst bantta (Masthead) ve giriş ekranında (LoginPage) aynı sarmalayıcı kullanılır. Renkler index.css
// token'larından (--noel-sapka / --noel-kurk / --noel-kurk-kenar); süs olduğu için ekran okuyucudan gizli.
import React from 'react';
import { useNoel } from '@/contexts/ThemeContext';

export function NoelSapkasi() {
  return (
    <svg
      className="noel-sapka"
      viewBox="0 0 64 48"
      aria-hidden="true"
      focusable="false"
      data-testid="noel-sapka"
    >
      <path
        className="noel-sapka__govde"
        d="M9 37C11 20 25 6 43 6c10 0 16 6 15 15-4-5-9-7-14-5 4 7 7 13 9 21Z"
      />
      <path className="noel-sapka__golge" d="M44 16c4 7 7 13 9 21h-6c-1-8-3-14-6-19Z" />
      <circle className="noel-sapka__kurk" cx="57" cy="23" r="5.5" />
      <rect className="noel-sapka__kurk" x="4" y="33" width="54" height="11" rx="5.5" />
    </svg>
  );
}

/** Logoyu sarar; Noel sezonunda üstüne şapka koyar. Sezon dışında yalnız çocuğu döndürür. */
export function NoelLogo({ children }: { children: React.ReactNode }) {
  const { noel } = useNoel();
  if (!noel) {
    return <>{children}</>;
  }
  return (
    <span className="noel-logo">
      {children}
      <NoelSapkasi />
    </span>
  );
}
