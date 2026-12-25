# ROCKET ARENA 3D — STATUS & TEST REPORT (2026-12-25)

## Patlatma ve yeniden doğma (2026-12-25, üçüncü yama)
- Süpersonik araba (≥ 22 m/s) burnuyla rakibe çarpınca rakip patlar: ateş, kıvılcım, arabanın kendi renginde uçan parçalar. 3 sn sonra kendi sahasının arka köşelerinden birinde, boş bir yerde, 33 boost'la döner. Çarpan araba hızını korur. Kafa kafaya ikisi de patlar. Takım arkadaşı, yavaş çarpma ve yandan sürtme patlatmaz.
- Ekranda: çarpana `PATLATTIN!`, patlayana `PATLADIN! 3·2·1`; kamera patlama yerinde kalır, dönünce arabaya geçer. Gol sonrası başlangıçta herkes sahadadır.
- Online: kararı kurucu verir (`src/game/DemolitionSystem.js`). Misafir kendi çarpmasını aynı kuralla kendi tabletinde hesaplar, patlamayı beklemeden görür. Ayarlar: `physics.demolition`.
- `PROTOCOL_VERSION` 8: bütün tabletler sayfayı yenilemeli.
- Testler: `demolition` (altı araba, sınır durumları, kafa kafaya, doğma yerleri, botlar, efekt, 5 ve 60 ms gecikmeli online'da tek ve aynı anda patlama).

## Yeni arabalar (2026-12-25, üçüncü yama)
- Low-poly paketteki 22 araba kaldırıldı. Yerine bu oyun için sıfırdan tasarlanan 5 araba geldi, dörder renk: **KARTAL**, **POYRAZ**, **PARS**, **LODOS**, **MANDA**. Tasarımlar özgündür, başka bir oyundan alınmamıştır. Gizli muz araba duruyor.
- Gerçekçi görünüm: yumuşak gövde yüzeyleri, metalik boya, koyu cam, yanan farlar / stoplar, jant + disk + kaliper, kapı ve kaput çizgileri, dokuya işlenmiş gölgeler. Boost alevi her arabanın kendi roket ağzından çıkar (POYRAZ'da iki alev).
- Yük: araba başına ~10 bin üçgen, tek malzeme. `cars.glb` 1,87 → 1,21 MB. Tekerlekler ayrıca gölge çizmediği için 3v3'te çizim çağrısı ~86 → ~65; yazılımsal çizicide kare süresi önceki sürümden %5-8 uzun.
- Çarpışma kutusu ve tekerlekler yine modelden ölçülür. Tablette kayıtlı eski araba seçimi KARTAL'a döner.
- Testler: `cars` (5 tasarım × 4 renk, üçgen / çizim çağrısı bütçesi, ortak model ve doku, roket ağzı konumları, eski kimlikler), `flight` (beş arabada da öne / arkaya / yana takla tam dönüp tekerlek üstüne iner).

## Akıcı online + hafif grafik yolu (2026-12-24, ikinci yama)
- **Misafirin arabası anında tepki verir.** Misafir tablet maçın kendi kopyasını çalıştırır (`src/online/GuestWorld.js`): kendi arabası ve top, kurucuyla aynı fizikle, girdinin yol süresi kadar ileride. Girdiler ait oldukları simülasyon adımıyla etiketlenir, kurucu tam o adımda uygular; iki dünya normalde aynıdır. Farklılık olursa kurucunun durumuna geri sarılır, girdiler yeniden oynatılır, görüntü ~0,1 sn'de kayarak düzelir.
- **Hızlı kanal:** Anlık durum ve girdiler sırasız, yeniden gönderilmeyen ikinci WebRTC kanalından ikili paketle gider (`src/net/wire.js`). Kaybolan paket arkasındakileri bekletmez. 1v1 paketi 824 → 123 bayt, 3v3 1815 → 283 bayt. Kanal açılamazsa aynı paketler eski güvenilir kanaldan gider.
- **Simülasyon ölçümü** (dalgalı ev Wi-Fi'ı: 6-16 ms gecikme, %1,5 kayıp, 70 ms takılmalar): tuştan görüntüye 97 → 0 ms; uzak / TURN bağlantısında 216 → 0 ms. Misafirin gördüğü araba ve top, kurucudakinden zamanın %95'inde en çok 4 cm farklı.
- **Tabletlerde hızlı çizim yolu** (`graphics.quality: 'auto'`): parlama ara katmanları yok, daha basit çim / duvar gölgelemesi, daha az seyirci. Yazılımsal çizicide kare maliyeti 731 → 390 ms. Ayarlar > Grafik kalitesi ile değiştirilebilir. Yetişemeyen cihazda çözünürlük 1,5 → 0,75'e kadar kendiliğinden düşer.
- Ekran kartı programları maç başlarken derlenir (ilk boost / gol donması). Skor, süre ve boost yazıları sadece değişince yazılır.
- Online ekranda **FPS · PING · KAYIP** satırı: FPS düşükse tablet, PING / KAYIP yüksekse ağ yavaştır.
- `PROTOCOL_VERSION` 6: iki tablet de sayfayı yenilemeli.
- Testler: `online-prediction` (paketler, üç ağ tipinde uyum ve akıcılık, zıplama tuşu kaybolmaması, gol / başlama / tekrar maç, mutatörler, 3v3), `p2p-transport` hızlı kanal. Ayrıca iki gerçek Chrome sayfası gerçek WebRTC ile 1v1 ve 2v2 oynatıldı (eşleştirme servisi taklit edildi).

## Uçuş, takla, kamera ve grafik (2026-12-24)
Referans: RocketSim (Rocket League araç fiziğinin ölçülmüş, açık kaynak modeli). Aynı girdiler iki tarafta çalıştırılıp karşılaştırıldı.
- **Zıplama:** Kalkışta burnu kaldıran 2,8 rad/s'lik itme kaldırıldı (araba kendi kendine ~57° dikiliyordu). Araba artık düz çıkar ve düz iner.
- **Takla:** Dikey hız sönümü 0,15 sn'den sonra başlıyor (önce takla anında kesiliyordu); dönüş 5,5 rad/s sınırından önce kesilmiyor, takla 360° tamamlanıp tekerlek üstüne iniyor. Takla iptali, takla sonrası kısa kilit, "stall" ve topun üstünde takla yenileme (flip reset) eklendi.
- **Uçuş:** Havada boost ivmesi 15 → 10,58 m/s² (gerçek değer). Havada asılı kalmak için burun ~38° yukarı olmalı.
- **Yan yatınca gaz** arabayı tekerlekleri üstüne çevirir (auto roll). Süspansiyon ve sürtünme ölçülmüş değerlere çekildi.
- **Saha:** 82 × 102,4 × 20,4 m (standart ölçü). Bu yüzden `PROTOCOL_VERSION` 5: iki tablet de sayfayı yenilemeli.
- **Kamera:** Arabayla birlikte takla atmaz; havada uçuş yönünü izler, ufuk düz kalır. Top kamerası yüksek topta arabanın altına iner. Mesafe büyük arabalara göre 4,0 m. Kayıtlı eski kamera ayarı bir kez sıfırlanır (bot zorluğu, gölge ve top kamerası tercihi korunur).
- **Dokunmatik:** Tam gazla zıplayınca burun yere dalmaz; çubuk ortaya gelene kadar "sadece gaz" sayılır. İkinci ZIPLA yine çubuk yönüne takla attırır.
- **Grafik hataları:** Yerden 15 cm yukarıda duran ve tekerlekleri, gölgeyi, takım ışığını örten sis katmanı kaldırıldı; takım ışığı havada arabaya yapışık kalmıyor; kenar yumuşatma (MSAA) ve renk çıkışı (tone mapping + sRGB) düzeltildi; parlama sadece gerçek ışıklarda; boost izi kesik noktalar yerine sürekli; 100 yazısı göstergeden taşmıyor. Misafir ekranında da boost izi ve gol efekti var.
- **Görünüm:** Gündüz stadyumu, çim dokusu, kapalı tribün, petek cam, top altı yer halkası, süpersonik iz, hızlı top izi, süspansiyon hareketi. 3v3'te çizim çağrısı 132 → 81. Yavaş cihazda çözünürlük kendiliğinden kademeli düşer.
- Yeni testler: `flight` (takla açısı ve inişi, yükseklikler, iptal, stall, auto roll, flip reset), `camera` (takla sırasında kamera, yüksek topta kadraj), `ipad-input-integration` (havada çubuk).

## Muz araba (2026-11-06)
- Kullanıcının muz modeli (Banan.fbx + doku) araba yapıldı: şasi, paketteki tekerlekler, krom tamponlar, farlar/stoplar, egzoz, ön cam, koltuk ve direksiyon. `public/cars/banana.glb` (~0,87 MB), garajda ilk sırada. 2,07 m uzun, 0,78 m geniş, 0,83 m yüksek; çarpışma kutusu modelden ölçüldü.
- Muz araba gizli: garajda görünmez, online ekranındaki oda kodu kutusuna gizli kod yazınca açılır (kod: `src/game/unlocks.js`). Botlar almaz; oda üretici gizli kodu oda kodu olarak vermez.
- Testler: 23 araba, iki model dosyası, muzun fizikte kendi tekerleklerinde durması ve sürülmesi, gizli kod / kilit / garaj gizleme (`secret-car`).

## Low-poly arabalar, top ölçeği (2026-11-05, ikinci yama)
- GT-R / Cayman GT4 kaldırıldı; low-poly paketten 22 araba (kamyon, traktör ve römorklu pikap hariç) orijinal doku ve modeliyle eklendi (`public/cars/cars.glb`, ~1,8 MB; `thumbs.webp`).
- Ölçek: önceki arabalar topun yanında çok küçüktü (1,45 × 0,6 × 0,42 m). Şimdi sedan 1,9 m (≈ top çapı), arabalar 1,8–2,05 m uzun, 0,54–0,80 m yüksek. Her arabanın hitbox'ı ve tekerlekleri kendi modelinden ölçülür (`carCatalog.js`, `carPhysics.js`); motor, boost, zıplama ve direksiyon herkeste aynı.
- Takım rengi: arabanın altında mavi / turuncu ışık. Garaj: resimli araba ızgarası.
- Düzeltme: misafir ekranında tekerlekler 5 cm gövdeye gömülü çiziliyordu (statik arabada süspansiyon dinlenme değeri yanlıştı).
- Yeni / güncel testler: `cars` (22 araba, topa göre boyut, model = hitbox, tekerlekler yerde ve fizikteki yerinde, araba başına fizik ile dinlenme yüksekliği ve sürüş, maç ortasında katılan oyuncunun hitbox'ı, takım ışığı, paylaşılan modeller).

## Gerçek arabalar + yeni garaj (2026-11-05)
- Eski düşük poligonlu araba ve kaplama / çizim düzenleyicisi kaldırıldı. Yerine iki gerçek model: Nissan GT-R Nismo (1,37 M → ~18,6 bin üçgen, 391 KB) ve Porsche 718 Cayman GT4 (2,9 M → ~41 bin üçgen, 735 KB), `public/cars/*.glb`.
- Tekerlekler ayrı parçalar: dönme, direksiyon ve süspansiyon fizikten okunur; kaliperler dönmez. Boya takım rengindedir.
- Garaj artık araba seçici (liste + döner platform). Seçim online'da `car` olarak gider; protokol sürümü 4.
- Yeni testler: `cars` (dosya boyutu, üçgen ve çizim çağrısı bütçesi, tekerlek konumları, takım boyası, lastiklerin yere değmesi, paylaşılan modellerin silinmemesi, yedek kutu araba). `online-integration`: roster'da araba seçimi.

## Bu sürümde
- **Sunucusuz online:** Raspberry Pi / Render / WebSocket sunucusu kaldırıldı. Odayı kuran tablet maçı çalıştırır (`src/net/MatchHost.js`), diğerleri WebRTC ile 4 karakterlik oda koduyla bağlanır (`src/net/PeerTransport.js`, PeerJS).
- **1v1 / 2v2 / 3v3:** Hem botlara karşı hem online. Boş koltuklara bot; maç ortasında katılan botun yerine geçer, çıkanın yerine bot geçer. Botlar takımda sırayla oynar (en yakın atak, diğerleri destek / kale).
- **Dokunmatik v3:** Analog sürüş çubuğu + ZIPLA/BOOST/DRIFT/KAMERA, düğmeler arası kaydırma, antrenmanda sıfırlama düğmeleri. Önceki sürümde `InputManager` dokunmatik tuşlara hiç bağlı değildi; bu yüzden 2 test kırmızıydı ve GitHub Pages yayını yapılmıyordu.

## Akıcılık + isim etiketi + garaj (2026-10-12, üçüncü yama)
- Misafir tarafındaki takılma: snapshot'lar varış zamanına göre oynatılıyordu ve kendi araban sürekli düzeltilen kaba bir tahminle çiziliyordu (kamera da onunla sarsılıyordu). Yeni zaman çizelgesi kurucunun simülasyon saatini kullanıyor; snapshot hızı 30 → 60/s (3v3: 40/s). Simülasyonda (Wi-Fi gecikme dalgalanması + kurucu kare dalgalanması) görünür takılan kare oranı %20-36'dan ~%0'a indi, temiz ağda gecikme ~114 ms'den ~53 ms'ye düştü.
- İsim etiketleri, GARAJ (kaplama düzenleyici, canlı 3D önizleme, parmakla çizim), kaplamaların online paylaşımı.
- Protokol sürümü 3 (eski sürümle katılan tablete "sayfayı yenile" denir).
- Yeni testler: `online-timeline`, `skins` (UV yönü dahil), `name-tags`, roster'da kaplama. Garaj, kaplamalı host/misafir oturumu ve etiketler tarayıcı simülasyonunda da denendi.

## Bağlantı güncellemesi (2026-10-12, ikinci yama)
- İlk gerçek denemede misafir tablette "zaman aşımı" görüldü. Sebep: PeerJS'in ücretsiz TURN sunucuları kapatılmış; doğrudan bağlantı kurulamayan ağlarda yedek yol yoktu.
- ICE listesi artık `src/config/network.js` içinden (STUN + isteğe bağlı TURN). Hatalar ayrıştırıldı: oda yok / kurucu yanıt vermedi / ağ yolu yok / eşleştirme servisi yok.
- Lobiye **BAĞLANTIYI TEST ET** eklendi. Ekran uyanık tutma isteği artık dokunuş anında yapılıyor (Safari kuralı).
- `network-config` testleri ve sahte aracıda "kurucu yanıt vermiyor" / "ağ yolu yok" senaryoları eklendi.

## Otomatik testler (`npm test`, Node 22)
- `physics`, `rules`, `arena`, `loop`, `bot` — mevcut fizik/kural/bot testleri (değişmedi).
- `bot-team` — takım rolleri (2v2 başlama vuruşunda takım başına tek bot topa gider), 30 sn 3v3 bot maçı kararlılığı.
- `online-integration` — oda doldurma, 1v1 otomatik başlama, 3v3 dengeli takım ataması, kurucunun erken başlatması, maç ortası katılma/ayrılma (bot devri), 30 Hz snapshot, input ACK, eski input zaman aşımı, sadece kurucu tekrar maç, flood/çöp paket koruması.
- `p2p-transport` — sahte PeerJS aracıyla: oda kodu kaydı, dolu kodda yeni kod, olmayan oda hatası, aracı kesintisi, sessiz bağlantıyı düşürme, ICE hatası.
- `online-protocol` — input temizleme, isim, paket ayrıştırma, oda kodu üretimi/normalleştirme/davet linki.
- `touch-controls`, `ipad-input-integration` — çubuk eşlemesi, yüzen çubuk, çoklu dokunuş, düğmeden düğmeye kaydırma, gizle/göster, klavyeye geçiş, takılı kalan girdi olmaması.
- `online-assets`, `pages-hosting`, `frontend` — dosya/DOM/import sözleşmeleri, Pi/Render kalıntısı olmaması, lockfile.
- `npm run test:smoke` — production build içeriği + sunucusuz 2v2 oda uçtan uca (kurucu + 2 misafir + 1 bot).

## Tarayıcı simülasyonu (jsdom, repo dışında çalıştırıldı)
`online-main.js` ve `App.js` gerçek DOM olayları ve gerçek Rapier fiziğiyle (WebGL çizimi taklit edilerek) çalıştırıldı:
kurucu akışı (2v2 oda, kadro, maçı başlatma, misafir girdisi/ACK, misafir çıkınca bot, odayı kapatma),
misafir akışı (davet linki, hatalı/olmayan kod mesajları, 1v1 otomatik başlama, maç sonu, kurucu kapatınca lobiye dönüş),
tek oyunculu 3v3/2v2/antrenman ve sadece dokunmatikle sürüş (çubuk + BOOST ile 1,5 sn'de ~16 m/s). Konsol hatası yok.

## Doğrulanamayanlar
- Gerçek iPad Safari'de WebGL görüntüsü, dokunmatik his ve gerçek WebRTC bağlantısı (iki gerçek cihaz) burada test edilemedi.
- PeerJS'in ücretsiz eşleştirme/TURN servisinin erişilebilirliği dış bir bağımlılıktır.
- 3v3'te kurucu tablet 6 arabanın fiziğini hesaplar ve 5 misafire veri gönderir; eski iPad'lerde performans ölçülmedi (Node'da tik başına ~0,2 ms).
