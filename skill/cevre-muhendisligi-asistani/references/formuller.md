# Yaygın Tasarım Formülleri

> Aşağıdaki tipik aralıklar **literatür** değerleridir (Metcalf & Eddy, Davis, Viessman,
> Tchobanoglous vb.). Tasarımda ilgili mevzuat, tebliğ ve idare şartnamesi esas alınmalıdır.
> Burada mevzuat limiti yoktur.

## İçindekiler
1. Nüfus projeksiyonu
2. Su ihtiyacı ve debiler
3. Basınçlı akım (Hazen-Williams, Darcy-Weisbach)
4. Serbest yüzeyli akım (Manning)
5. Yağmursuyu (rasyonel metot)
6. Atıksu arıtma
7. Katı atık
8. Birim dönüşümleri

## 1. Nüfus projeksiyonu
- Aritmetik: P_n = P_0 + k_a·n,  k_a = (P_2 − P_1)/(t_2 − t_1)
- Geometrik (bileşik): P_n = P_0·(1 + r)^n,  r = (P_2/P_1)^(1/(t_2−t_1)) − 1
- Üstel: P_n = P_0·e^(k·n)
- Azalan hızlı artış / lojistik: doygunluk nüfusu P_s ile, P = P_s / (1 + m·e^(−b·t))
- Not: İller Bankası şartnamesinde kullanılan yöntem ve artış hızı sınırları şartnameden kontrol edilmelidir.

## 2. Su ihtiyacı ve debiler
- Q_ort,gün = N × q (L/kişi·gün) ; kayıp/kaçak ayrıca eklenir
- Q_maks,gün = k_1 × Q_ort ; Q_maks,saat = k_2 × Q_ort (k katsayıları şartnameden)
- Yangın suyu: şartname/yönetmeliğe göre debi ve süre
- Depo hacmi: düzenleme hacmi + yangın hacmi + arıza/rezerv hacmi
- Atıksu: Q_atıksu ≈ (0,8–1,0) × Q_su + sızma (literatür)

## 3. Basınçlı akım
- Hazen-Williams (SI): V = 0,849 · C · R^0,63 · S^0,54 ; Q = 0,278 · C · D^2,63 · S^0,54 (Q m³/s, D m)
  - h_f = 10,67 · L · Q^1,852 / (C^1,852 · D^4,87)
  - C (literatür): PE/PVC ~140–150, düktil (çimento kaplı) ~130–140, eski çelik ~100
- Darcy-Weisbach: h_f = f · (L/D) · V²/(2g) ; f → Swamee-Jain:
  f = 0,25 / [log10(ε/(3,7D) + 5,74/Re^0,9)]²
- Yerel kayıplar: h_m = K · V²/(2g)
- Pompa gücü: P = ρ·g·Q·H / η (W)
- Tipik şebeke hızı (literatür): ~0,5–2,0 m/s

## 4. Serbest yüzeyli akım (Manning)
- V = (1/n) · R^(2/3) · S^(1/2) ; Q = V·A
- Dolu dairesel kesit: R = D/4 ; Q_dolu = (0,3117/n) · D^(8/3) · S^(1/2)
- Kısmi dolu: θ = 2·arccos(1 − 2h/D) ; A = D²/8·(θ − sinθ) ; P = D·θ/2
- n (literatür): PVC/HDPE ~0,009–0,011, beton ~0,013–0,015
- Min/maks hız ve doluluk oranı sınırları şartnameden kontrol edilmeli.

## 5. Yağmursuyu (rasyonel metot)
- Q = C · i · A / 360  (Q m³/s, i mm/saat, A ha)  ya da Q = 0,278·C·i·A (A km²)
- Ağırlıklı C = Σ(C_j·A_j)/ΣA_j
- Toplanma süresi t_c = t_giriş + t_akış ; Kirpich: t_c(dk) = 0,0195 · L^0,77 · S^−0,385 (L m)
- i: bölgenin yağış şiddeti-süre-tekerrür (ŞST/IDF) eğrisinden, t = t_c için (DSİ/MGM verisi)
- Rasyonel metot küçük havzalar için uygundur (literatür: ~< 80–200 ha).

## 6. Atıksu arıtma
- Kirlilik yükü: L (kg/gün) = C (mg/L) × Q (m³/gün) / 1000
- Eşdeğer nüfus: EN = BOİ yükü (g/gün) / 60 (g BOİ/kişi·gün)
- Izgara: yaklaşım hızı, çubuk arası hız; yük kaybı h = (V² − v²)/(2g·0,7)
- Çöktürme: yüzey yükü SOR = Q/A (m³/m²·gün) ; bekleme süresi t = V/Q ; savak yükü = Q/L_savak
- Aktif çamur:
  - F/M = Q·S_0 / (V·X)  (kg BOİ/kg UAKM·gün) — literatür ~0,2–0,4 (konvansiyonel)
  - Çamur yaşı SRT = V·X / (Q_w·X_w + Q_e·X_e) — literatür ~5–15 gün (nitrifikasyonla daha uzun)
  - Hacimsel yük = Q·S_0 / V
  - Hidrolik bekleme süresi HRT = V/Q
  - Havuz hacmi: V = SRT·Q·Y·(S_0 − S) / [X·(1 + k_d·SRT)]
  - Çamur üretimi: P_x = Y_obs·Q·(S_0 − S), Y_obs = Y/(1 + k_d·SRT)
  - Oksijen ihtiyacı: O_2 = Q·(S_0 − S)/f − 1,42·P_x (+ 4,57·Q·NO_x nitrifikasyon), f ≈ 0,68 (BOİ5/BOİu)
  - Geri devir oranı: R = X / (X_r − X)
- Dezenfeksiyon: CT = C (mg/L) × t (dk)
- Kinetik katsayılar (Y, k_d, μ_max, K_s) literatürden ve sıcaklık düzeltmesiyle: k_T = k_20·θ^(T−20)

## 7. Katı atık
- Atık miktarı = N × w (kg/kişi·gün) ; projeksiyonda kişi başı artış oranı kabul edilir
- Depo hacmi = M / ρ_sıkışmış + örtü malzemesi hacmi (örtü oranı literatür ~%10–20)
- Depo ömrü = V_depo / yıllık gereken hacim
- Sızıntı suyu (basit su dengesi): L = P − R − E_T − ΔS (mm) ; Q = L·A
- Toplama aracı sayısı = günlük atık / (araç kapasitesi × sefer sayısı × doluluk)
- Kompost C/N oranı (literatür): ~25–35

## 8. Birim dönüşümleri
- 1 L/s = 86,4 m³/gün ; 1 m³/saat = 24 m³/gün
- mg/L = g/m³ ; ppm (su) ≈ mg/L
- 1 ha = 10 000 m² ; 1 km² = 100 ha
- 1 bar ≈ 10,2 mSS ; 1 atm = 10,33 mSS
