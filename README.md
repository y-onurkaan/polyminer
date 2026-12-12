# POLYMINER

**Neon Çöl** atmosferinde geçen, saf TypeScript + HTML5 Canvas 2D ile geliştirilmiş 2D bilimkurgu yeraltı madencilik ve keşif oyunu.

Paletli göçebe kazıcı aracınla kızıl çöl kabuğundan magma çekirdeğine in; değerli maden damarlarını çıkar, yüzeydeki üslerde aracını geliştir, kadim fosilleri Arkeoloji Müzesi'nde topla ve derinlerdeki **Kadim Çekirdek**'e ulaş.

**[▶ Tarayıcıda Oyna](https://y-onurkaan.github.io/polyminer/)**

> Oyun motoru kullanılmadan saf TypeScript, HTML5 Canvas 2D ve Web Audio API ile sıfırdan geliştirildi. Vite ile derlenir, masaüstü ve mobilde çalışır.

---

## Dünya ve Biyomlar

| Biyom | Derinlik | Atmosfer & Öne Çıkanlar |
|---|---|---|
| **Kızıl Çöl Kabuğu** | 0 – 120 m | Yüzey üsleri (İkmal, Atölye, Arkeoloji Müzesi), Bakır & Demir damarları |
| **Alacakaranlık Kuvars** | 120 – 260 m | Kuvars mağaraları, Gümüş damarları ve ilk kadim fosiller |
| **Neon Bazalt Katmanı** | 260 – 410 m | Sert bazalt kaya, gaz yarıkları, Altın & Zümrüt damarları |
| **Vapor Magma Çekirdeği** | 410 – 550 m | Yüksek hararet, magma kayaları, kanat jeodlarında Elmas ve mühürlü **Kadim Çekirdek** |

## Öne Çıkan Özellikler

- **Hibrit 2D Görsel Motor (60 FPS):** Yüksek çözünürlüklü Neon Çöl gökyüzü, 3 yüzey istasyonu, dikişsiz biyom katman atlasları, çok yüzeyli maden & fosil sprite'ları ve dinamik Canvas ışık/parçacık efektleri.
- **Yüzey Üsleri:**
  - **İkmal İstasyonu:** Otomatik yakıt ikmali ve gövde onarımı.
  - **Atölye Hangarı:** Maden satışı, 6 kademeli araç yükseltmeleri (Matkap, Gövde, Yakıt Deposu, Motor, Radar, Radyatör) ve sarf malzemeleri.
  - **Arkeoloji Müzesi:** Haritanın derinliklerine gömülü 6 kadim fosilin sergilendiği ve kalıcı güçlendirmeler kazandıran anıtsal arşiv.
- **Manyetik Asansör Rayı:** İlk 3 biyomda yakıt harcamadan ve düşme hasarı almadan hızlı dikey seyir (`C` ile döşe, `2x W` / `2x S` ile otomatik sürüş).
- **Sismik Sonar & Sis (Fog of War):** Sol altta canlı derinlik/sonar kapsülü, radar yükseltmeleriyle gizli fosil ve çekirdek tespiti.
- **Online Co-op (P2P WebRTC / PeerJS):** Sunucusuz, `POLY-XXXXXX` oda koduyla arkadaşlarınla aynı madende ortak kasa ve anlık tünel/ray paylaşımı.
- **Masaüstü & Mobil Destek:** Klavye kontrollerinin yanında dokunmatik cihazlar için özel vektör sanal kumanda.
- **Otomatik Yerel Kayıt:** Solo ilerleme `localStorage` üzerinde güvenle saklanır; Co-op'a misafir olarak katıldığında solo kaydın korunur.

## Online Co-op Nasıl Oynanır?

1. Üst bardaki **ONLINE CO-OP** butonuna tıkla.
2. Pilot adını ve araç rengini seç.
3. **Oda Kur (Host):** Tek tıkla `POLY-XXXXXX` oda kodu üret ve arkadaşına gönder.
4. **Odaya Katıl (Misafir):** Aldığın kodu girip aynı madene bağlan.

## Kontroller

| Tuş | İşlev |
|---|---|
| `W` `A` `S` `D` / Ok tuşları | Hareket, dikey itki (VTOL), kazma |
| `R` | Yedek yakıt kullan (`+50L`) |
| `T` | Tamir kiti kullan (`+50` Gövde) |
| `Q` | Yüzeye acil ışınlanma |
| `X` | Sismik dinamit patlat (`3×3`) |
| `C` | Asansör rayı döşe (basılı tut) |
| `2x W` / `2x S` | Rayda otomatik yukarı / aşağı seyir (`Boşluk` ile durdur) |

## Geliştirme

```bash
npm install
npm run dev      # geliştirme sunucusu (http://localhost:5173)
npm test         # Vitest birim testleri
npm run build    # TypeScript kontrol + Vite üretim derlemesi -> dist/
npm run preview  # üretim çıktısını yerelde önizle
```

`main` dalına yapılan her güncelleme GitHub Actions ile otomatik olarak GitHub Pages'e yayınlanır (`.github/workflows/deploy.yml`).

Teknik mimari detayları için [ARCHITECTURE.md](ARCHITECTURE.md) dosyasına bakabilirsin.

## Lisans

[MIT](LICENSE)
