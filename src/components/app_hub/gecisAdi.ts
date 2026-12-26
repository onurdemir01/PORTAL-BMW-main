// src/components/app_hub/gecisAdi.ts — aramada seçilen adın ayrıntı başlığına dönüşmesi için ortak geçiş adı
export const uygulamaGecisAdi = (tip: string, ad: string): string => `uygulama-${tip}-${ad}`;
