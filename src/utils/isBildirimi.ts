// src/utils/isBildirimi.ts — iş bitince tarayıcı bildirimi (kullanıcı menüsünden açılır, varsayılan kapalı)

const ANAHTAR = 'portal-is-bildirimi';
const DURUM: Record<string, string> = {
  successful: 'başarıyla bitti',
  failed: 'başarısız',
  error: 'hata ile bitti',
  canceled: 'iptal edildi'
};

export const isBildirimiVar = (): boolean => 'Notification' in globalThis;

export function isBildirimiAcik(): boolean {
  try {
    return (
      isBildirimiVar() &&
      Notification.permission === 'granted' &&
      localStorage.getItem(ANAHTAR) === '1'
    );
  } catch {
    return false;
  }
}

/** Açma isteği tarayıcı iznini sorar; verilmezse kapalı kalır. Sonuç: açık mı. */
export async function isBildirimiAyarla(ac: boolean): Promise<boolean> {
  try {
    if (!ac) {
      localStorage.removeItem(ANAHTAR);
      return false;
    }
    if (!isBildirimiVar() || (await Notification.requestPermission()) !== 'granted') {
      return false;
    }
    localStorage.setItem(ANAHTAR, '1');
    return true;
  } catch {
    return false;
  }
}

/** Yalnız sekme arkadayken: öndeyken iş çubuğu zaten görünür. */
export function isBittiBildir(baslik: string, durum: string): void {
  if (!document.hidden || !isBildirimiAcik()) {
    return;
  }
  try {
    const b = new Notification(baslik, { body: `İş ${DURUM[durum] ?? durum}`, tag: baslik });
    b.onclick = () => {
      window.focus();
      b.close();
    };
  } catch {
    /* tarayıcı reddetti: iş çubuğu yine doğruyu gösterir */
  }
}
