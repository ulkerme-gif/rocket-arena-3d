# Rocket Arena 3D

Tarayıcıda çalışan, Rocket League'den ilham alan özgün 3D araba futbolu (Three.js + Rapier).
GitHub Pages'te yayınlanır. **Hiçbir sunucu gerekmez**: Raspberry Pi, Render veya Mac açık olmak zorunda değil.

- Kurulum / güncelleme: [TABLET_ODA_KURULUM.md](TABLET_ODA_KURULUM.md)
- GitHub Pages ilk kurulum: [GITHUB_PAGES_KURULUM_TR.md](GITHUB_PAGES_KURULUM_TR.md)

## Oyun modları

- **Botlara karşı:** 1v1, 2v2 veya 3v3. Takım arkadaşların ve rakiplerin bot. Seçim tarayıcıda hatırlanır.
- **Online · arkadaşlarla:** Biri tabletinde 1v1 / 2v2 / 3v3 oda kurar, diğerleri 4 karakterlik oda koduyla (veya davet linkiyle) katılır. Boş yerlere bot geçer. Maç sırasında katılan biri bir botun yerine geçer; çıkan oyuncunun yerine bot geçer, maç durmaz.
- **Serbest antrenman.**
- **Garaj · araba seçimi:** bu oyun için sıfırdan tasarlanmış 5 roket arabası, dörder renk (ve bir de gizli araba 🤫): **KARTAL** (çift kuyruklu spor araba), **POYRAZ** (uzun kuyruklu yarış prototipi, çift roket), **PARS** (yüksek arazi yarışçısı), **LODOS** (eski usul yuvarlak hatlı), **MANDA** (kasasında roket taşıyan kamyon), resimli kartlar ve döner platformda canlı 3D önizleme. Arabalar topa göre büyük ölçekte (≈ top çapı kadar uzun). Her arabanın çarpışma kutusu ve tekerlekleri kendi modelinden ölçülür; motor, boost ve yol tutuşu herkeste aynıdır. Takım, arabanın altındaki mavi / turuncu ışıktan belli olur; online maçlarda herkes senin arabanı görür.
- **Patlatma:** Boost'la tam hıza çıkıp (tekerleklerin arkasında ışık izi varken) rakibe burnunla çarparsan rakip patlar, sen yoluna devam edersin. Patlayan araba 3 saniye sonra kendi kalesinin yanında 33 boost'la döner. Kafa kafaya tam hızda ikisi de patlar; takım arkadaşı patlamaz. Botlar da patlatabilir. Online'da da geçerli.
- **İsim etiketleri:** Diğer arabaların üstünde oyuncu adı (botlarda `BOT`), takım rengiyle.

## Online nasıl çalışır

- Odayı kuran tablet "geçici sunucu"dur: fizik, skor, kurallar ve botlar o tablette çalışır (`src/net/MatchHost.js`). Kurucunun kendi arabası doğrudan simülasyondan çizilir, gecikmesi yoktur.
- Tabletler WebRTC ile doğrudan bağlanır (`src/net/PeerTransport.js`, PeerJS). Birbirlerini bulmak için PeerJS'in ücretsiz eşleştirme servisi (0.peerjs.com) **yalnızca bağlantı kurulurken** kullanılır; maç verisi oradan geçmez.
- Oda kodu, kurucunun eşleştirme servisindeki adresidir (`src/net/roomCode.js`). Kodlarda 0/O, 1/I/L yoktur.
- Misafirin arabası kendi tabletinde anında tepki verir; kurucu saniyede 60 küçük paketle doğru durumu gönderir, fark olursa görüntü yumuşakça düzelir (`src/online/GuestWorld.js`, `src/net/wire.js`).
- Sol üstteki **FPS · PING · KAYIP** satırı: FPS düşükse tablet zorlanıyor (Ayarlar > Grafik kalitesi: Hızlı, Gölgeler kapalı), PING / KAYIP yüksekse Wi-Fi yavaş.
- Doğrudan bağlantı kurulamayan ağlar için aracı sunucu (TURN) `src/config/network.js` dosyasından ayarlanır (ücretsiz ExpressTURN hesabı; adımlar `TABLET_ODA_KURULUM.md` içinde). Lobideki **BAĞLANTIYI TEST ET** ağın ne izin verdiğini gösterir.
- Kurucu Safari'den çıkarsa veya ekranı kilitlerse maç herkes için durur; kurucu odayı kapatınca oda biter.

## iPad'de klavyesiz oynama

| Kontrol | Nasıl |
| --- | --- |
| Sür | Sol başparmağı ekranın sol altına koy; çubuk oraya gelir. **Yukarı = gaz, aşağı = geri, sağa/sola = dön.** Havada aşağı çek = burun yukarı. Kalkışta yukarıda tuttuğun çubuk burnu eğmez; ortaya getirip tekrar itince eğer. |
| ZIPLA | Sağdaki mavi düğme; basılı tutunca daha yüksek. Havada tekrar bas: takla (yön çubuktan). Çubuk ortadaysa çift zıplama. |
| Uçmak | ZIPLA, çubuğu aşağı çekip burnu kaldır, BOOST'a bas. Burun ~40°'den yukarıdaysa yükselirsin. |
| BOOST | Sağ alttaki turuncu düğme. Parmağını kaldırmadan ZIPLA'ya kaydırabilirsin. |
| DRIFT | Yerde drift; havada çubukla birlikte kendi ekseninde döndürme (air roll). Yan yattıysan gaza bas, araba doğrulur. |
| KAMERA | Top kamerası aç/kapat. |
| ARABA ↺ / TOP ↺ | Sadece serbest antrenmanda (sol üst). |

Klavye bağlıysa sağ üstteki **🎮 TUŞLARI GİZLE** ile ekran tuşları kapanır; tercih hatırlanır.
İpucu: Safari'de **Paylaş → Ana Ekrana Ekle** ile Safari çubukları olmadan tam ekran oynanır.

## Klavye

| Tuş | İşlev |
| --- | --- |
| W / S | Gaz / geri |
| A / D | Sola / sağa dön |
| Space | Zıplama, tekrar basınca ikinci zıplama / flip |
| Sol Shift | Boost |
| Sol Ctrl | Drift / serbest air roll |
| Q / E | Air roll |
| C | Top kamerası |
| Esc veya P | Pause / devam (tek oyunculu) |
| R / T | Serbest antrenmanda arabayı / topu sıfırla |
| H | Debug göstergesi |

Gamepad desteği `InputManager` üzerinden sağlanır.

## Geliştirme

```bash
npm ci
npm test            # Node testleri (fizik, kurallar, bot, oda sistemi, dokunmatik)
npm run build       # dist/ (GitHub Pages)
npm run test:smoke  # build + sunucusuz 2v2 oda uçtan uca
npm run dev         # Vite geliştirme sunucusu
```

Teknik notlar: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/INTERFACES.md](docs/INTERFACES.md), [docs/STATUS_AND_TESTS.md](docs/STATUS_AND_TESTS.md).
