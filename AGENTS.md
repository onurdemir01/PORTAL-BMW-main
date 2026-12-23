# BMW Portal — ajan ve geliştirici kuralları

Kurulum, dağıtım, kurum ayarı ve TLS: [README.md](README.md).

- **Repo public.** Sır, parola (test ve sahte değer dahil), iç ad (kurum alan adı, sunucu, IP, kişi) ve `.har`
  commit edilmez. Kurum adları koda değil `KURUM_AYAR_DOSYASI`'na yazılır. Testler sır biçimli girdiyi
  çalışma anında üretir (`server/__tests__/fixtures/sahte-sir.cjs`). Testte sır adlı ayarın yanında değer durmaz,
  değişken bile: tarama adı ve yanındaki kelimeyi okur. `sirAyari('AD')` kullanılır.
- **0 zafiyet.** Kuruma ve sunucuya giden çalışma zamanı paketi (kök `package.json` / kilit) kurum
  taramasından 0 zafiyetle geçer. Yeni paket sürümü en az 7 gün bekler; güvenlik düzeltmesi bundan muaftır.
  Paket değişikliği `gelistirme/`'de yapılır, ardından `npm run manifest`.
- **PR akışı.** `main`'e PR'sız commit gitmez. Teslimden önce `npm test` ve `npm run test:ui` koşturulur;
  sonuç sayılarıyla raporlanır.
- **Testler.** Node testleri `*.test.js` adını taşır (`*.test.cjs` değil): kurumsal Sonar testi yalnız
  `*.test.js` / `*.test.tsx` adından tanır. Yeni `__tests__` dizini `scripts/run-tests.cjs` `TEST_DIRS`'e
  eklenir.
- **Repo hijyeni.** Kullanılmayan dosya bırakılmaz. Tek seferlik betik, iş kaydı ve oturum raporu repoya
  girmez; git geçmişi arşivdir.
- **Tek yazar.** Aynı dala aynı anda tek ajan yazar. Başka bir ajanın açık PR'ı, o ajan durdurulmadan
  devralınmaz.
