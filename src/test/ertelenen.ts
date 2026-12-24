// src/test/ertelenen.ts — yanıtını testin istediği anda veren istek ("geç gelen yanıt" testleri).
export interface Ertelenen<T> {
  soz: Promise<T>;
  coz: (deger: T) => void;
  dusur: (hata: unknown) => void;
}

export function ertelenen<T = unknown>(): Ertelenen<T> {
  let coz!: (deger: T) => void;
  let dusur!: (hata: unknown) => void;
  const soz = new Promise<T>((r, j) => {
    coz = r;
    dusur = j;
  });
  return { soz, coz, dusur };
}
