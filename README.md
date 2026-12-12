# Çevre Mühendisliği Cep Asistanı

Telefonda çevrimdışı çalışan kişisel çevre mühendisliği uygulaması (PWA).

## Faz 1 (tamamlandı)
- Mevzuat kütüphanesi: PDF, Word (.docx), TXT, fotoğraf yükleme; konu ve tür sınıflandırması
- Taranmış PDF ve fotoğraflar için cihaz üzerinde Türkçe OCR (tesseract.js)
- Tüm belgelerde tam metin arama (Türkçe karakter ve ünsüz yumuşaması toleranslı, "tam ifade" desteği)
- Belge okuyucu: belge içi arama, vurgulama, orijinal sayfa görüntüsü, not, favori
- Tamamen çevrimdışı çalışma; tüm veriler yalnızca telefonda (IndexedDB)

## Faz 2 (tamamlandı): Hesaplar (34 adet)
- İçme suyu: nüfus projeksiyonu, su ihtiyacı, depo hacmi, Hazen-Williams, Darcy-Weisbach, çap seçimi, pompa gücü, su kaybı, kimyasal dozaj, CT, çökeltim/filtre
- Kanalizasyon: atıksu debisi + pik faktörü, Manning kısmi dolu, kanal çapı seçimi, minimum eğim
- Atıksu arıtma: ızgara, kum tutucu, ön/son çöktürme, aktif çamur, oksijen/hava ihtiyacı, çamur hacmi/susuzlaştırma, giderim verimi ve deşarj kontrolü
- Yağmursuyu: ağırlıklı akış katsayısı, rasyonel metot (doğrudan i veya IDF katsayıları), toplanma süresi, boru boyutlandırma, dikdörtgen kanal/menfez
- Katı atık: atık miktarı projeksiyonu, düzenli depolama hacmi/ömrü, sızıntı suyu, toplama aracı sayısı, kompost karışımı
- Genel: kirlilik yükü, birim dönüştürücü
- Adım adım çözüm, kontroller, kayıtlı hesaplar, PDF rapor, paylaş
- Doğrulama testleri: `node test/calc.test.mjs`

## Faz 3a (tamamlandı): Tablo altyapısı
- Tablolar ekranı: konu grupları, tüm hücrelerde arama, sabit başlıklı görüntüleyici, satır süzme, kaynak bilgisi
- Kendi tablonu ekle: Excel'den kopyala-yapıştır (sekme / noktalı virgül / virgül ayraçlı)
- Deşarj kontrolünde "Limitleri tablodan al"
- Ana sayfa aramasında tablo sonuçları
- `scripts/tablo_cikar.py`: Word/PDF/HTML mevzuat dosyasından tabloları çıkarıp kontrol önizlemesi üretir
- Testler: `node test/tables.test.mjs`

## Faz 3b (sürüyor): Resmî tablolar
- SKKY Ek tabloları (119; son değişiklik RG 23/10/2025-33056) ve SKKY İdari Usuller Tebliği numune alma sıklığı tabloları (1.a, 1.b)
- `scripts/mevzuat_tablolari.py`: `tablo_cikar.py` çıktısını değer değiştirmeden uygulama biçimine çevirir (birim ayırma, elle düzeltmeler kaynak notunda yazılır)

## Faz 4 (tamamlandı): Mevzuat güncellik takibi
- GitHub Actions her gün 07:13'te (TR) Resmî Gazete fihristini tarar (`scripts/rg_takip.mjs`), sonucu `app/data/guncellemeler.json`'a yazar ve yayınlar
- Takip listesi ve anahtar kelimeler: `scripts/takip-listesi.json` (takip = listedeki mevzuatta değişiklik, ilgili = anahtar kelime)
- Uygulamada: ana sayfa uyarısı, güncellemeler ekranı, kütüphanedeki belgelerle eşleştirme, okundu işaretleme, çevrimdışı son liste
- Service worker artık yalnızca değişen dosyaları indirir (dosya başına içerik özeti)
- Not: mevzuat.gov.tr yurt dışı bağlantılara yanıt vermediği için takip Resmî Gazete üzerinden yapılır
- Testler: `node test/takip.test.mjs`

## Faz 5 (tamamlandı): Asistan
- Şablonlar: serbest soru, belge özeti, mevzuat özeti, hesap raporu, deşarj uygunluk.
- "Claude uygulamasında sor": soru, şablon talimatı, kısa kurallar ve ekler (belgenin kendisi, kayıtlı hesap raporu) Android paylaş menüsüyle Claude uygulamasına aktarılır; cevap kullanıcının Claude Pro hesabından gelir. API anahtarı kullanılmaz.
- Cevap "📋 Panodan yapıştır" ile tek dokunuşla ya da Claude uygulamasından paylaş menüsüyle (uygulama ana ekrana yüklüyse, manifest `share_target`) geri alınıp ilgili soruya kaydedilir.
- ⚡ Hemen cevapla (`app/js/quick.js`): yapay zekâ ve internet olmadan; sektör + parametre → resmî tablodaki limit, ölçüm değerleri verilirse uygunluk karşılaştırması, numune alma sıklığı (debi / eşdeğer nüfus), "madde N" → kütüphanedeki madde metni, ilgili hesap ekranları ve kütüphane eşleşmeleri. Her cevap kaynak tabloya bağlantılı.
- Çevrimdışı taslak: yapay zekâ kullanmadan belge yapısından (madde ve tablo başlıkları, RG tarihi) ve kayıtlı hesaplardan rapor taslağı.

## Yedekleme
- Ayarlar → Yedekleme: belgeler, orijinal dosyalar, kayıtlı hesaplar, kendi tablolar, asistan geçmişi ve ayarlar tek `.cevreyedek` dosyasına yazılır.
- Geri yükleme: "Birleştir" veya "Tamamen değiştir". Eksik/yarım inmiş yedek hiçbir veriyi değiştirmeden reddedilir.

## Yol haritası
- Faz 3b: Kalan resmî tablolar (KAAY, İnsani Tüketim Amaçlı Sular, Düzenli Depolama, AAT Teknik Usuller, Atık Yönetimi)
- Faz 3: Yönetmelik tabloları ve hazır mevzuat paketi
- Faz 4: Mevzuat güncellik takibi (GitHub Actions + Resmî Gazete)
- Faz 5: Asistan (Claude uygulamasına paylaşım), rapor şablonları, çevrimdışı taslak

## Geliştirme
```
npm install
npm run serve   # http://localhost:8765
```
Yayın: `main` dalına her gönderimde GitHub Actions uygulamayı derleyip GitHub Pages'e yükler.

`skill/` klasöründe Claude için "Çevre Mühendisliği Asistanı" becerisi bulunur.
