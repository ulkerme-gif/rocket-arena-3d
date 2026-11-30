# Rocket Arena oda sunucusu (Raspberry Pi)

Odayı kuran cihaz (host) fiziği hesaplar. Bu sunucu sadece oda kodu dağıtır ve mesajları taşır.
Misafirin mesajı yalnızca host'a gider; host'un mesajı tüm misafirlere (veya `to` ile tek birine) gider. Bir odaya en fazla 6 kişi girer (3v3).

## Pi'ye kurulum

```bash
sudo apt update && sudo apt install -y nodejs npm git
git clone https://github.com/ulkerme-gif/rocket-arena-3d.git ~/rocket-arena
cd ~/rocket-arena/server && npm install
node server.js            # deneme; Ctrl+C ile durdur
```

## Açılışta otomatik başlat

```bash
sudo cp rocket-arena.service /etc/systemd/system/
sudo systemctl enable --now rocket-arena
journalctl -u rocket-arena -f      # canlı kayıtlar
```

## İnternete aç (Tailscale Funnel)

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale funnel --bg 8787
```

Çıkan `https://….ts.net` adresini tarayıcıda açınca test sayfası gelir.
Oyunda `src/net/RoomClient.js` içindeki `ROOM_SERVER_URL` değerini `wss://….ts.net` yap.

## Güncelleme

```bash
cd ~/rocket-arena && git pull && cd server && npm install
sudo systemctl restart rocket-arena
```

## Protokol (JSON)

| İstemci → sunucu | Sunucu → istemci |
|---|---|
| `{t:'create', name}` | `{t:'created', code, id:0, players}` |
| `{t:'join', code, name}` | `{t:'joined', code, id, players}` |
| `{t:'send', d, to?}` | `{t:'msg', from, d}` |
| `{t:'leave'}` | `{t:'peer-join', id, name}` / `{t:'peer-leave', id}` |
| | `{t:'room-closed', reason}` / `{t:'error', code, message}` |
