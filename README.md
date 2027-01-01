<p align="right">Türkçe | <a href="README.en.md">English</a></p>

<p align="center"><img src="docs/assets/readme/logo.svg" width="88" height="88" alt="FARABİ logosu: iki rafa dizilmiş kitaplar F harfini ve bir barkodu oluşturuyor, bir kitap yana yatmış"></p>

<h1 align="center">FARABİ</h1>

<p align="center"><b>Hangi kitap nerede, kimde, ne zaman dönecek?</b><br>Okul kütüphaneleri için ücretsiz ve açık kaynaklı program.</p>

<p align="center">
  <a href="#kurulum"><img src="docs/assets/readme/install-tr.svg" height="64" alt="Okulunuza kurun: Pardus ve Windows için ücretsiz"></a>
</p>

<p align="center">
  <img src="docs/assets/readme/hero.png" width="840" alt="Kitap dolu bir rafta tek bir boşluk var. Boşluktan çıkan ok FARABİ'nin kartını gösteriyor: kitabın adı, rafı ve tahmini dönüş günü">
  <br>
  <sub>Raftaki boşluğun cevabı: kitap ödünçte, dönüş günü belli. Kart FARABİ'nin kendi ekranından; raf çizim, kitaplar ve tarihler örnektir.</sub>
</p>

<p align="center">
  <a href="CHANGELOG.md"><img alt="Son sürüm" src="https://img.shields.io/github/v/tag/order-afk/farabi?sort=semver&style=flat&label=s%C3%BCr%C3%BCm&labelColor=1F1C18&color=A34323"></a>
  <img alt="Günlük kullanımda internet gerekmez" src="https://img.shields.io/badge/internet-g%C3%BCnl%C3%BCk%20i%C5%9Fte%20gerekmez-0B525B?style=flat&labelColor=1F1C18">
  <img alt="T.C. kimlik numarası istenmez" src="https://img.shields.io/badge/T.C.%20kimlik%20no-istenmez-0B525B?style=flat&labelColor=1F1C18">
  <img alt="Arayüz dili Türkçe" src="https://img.shields.io/badge/aray%C3%BCz-T%C3%BCrk%C3%A7e-0B525B?style=flat&labelColor=1F1C18">
  <a href="LICENSE"><img alt="Lisans: GNU AGPL v3" src="https://img.shields.io/badge/lisans-AGPL--3.0-0B525B?style=flat&labelColor=1F1C18"></a>
</p>

<p align="center">
  <a href="#nasıl-çalışır">Nasıl çalışır</a> |
  <a href="#kim-ne-görür">Kim ne görür</a> |
  <a href="#özellikler">Özellikler</a> |
  <a href="#kurulum">Kurulum</a> |
  <a href="#sık-sorulanlar">Sık sorulanlar</a> |
  <a href="#yardım-ve-katkı">Yardım</a> |
  <a href="#geliştirme">Geliştirme</a>
</p>

## Neden FARABİ?

Kütüphane kaydı defterde tutulunca “Bu kitap nerede?” sorusunun cevabı sayfa karıştırarak bulunur. FARABİ o defterin
yerini alır. Kitaplar, market kasasındaki gibi barkod okutularak verilir ve geri alınır; kaydı program tutar.

- **Aranan kitap bulunur.** Öğrenci kitabın adını yazar, hangi rafta olduğunu ya da ödünçte olduğunu görür.
- **Geciken kitap unutulmaz.** Kimde hangi kitabın kaldığı tek listede durur, Excel olarak indirilir.
- **İnternet kesilse de çalışır.** Program okuldaki bir bilgisayara kurulur, öbürleri okul ağından tarayıcıyla açar.
- **Eski bilgisayar yeter.** 3–4 GB bellekli kütüphane bilgisayarları düşünülerek yapıldı; tarayıcının güncel olması
  gerekir.
- **Öğrenci bilgisi okulda kalır.** T.C. kimlik numarası hiçbir yerde istenmez.

İlk pilot kurulumu Farabi Anadolu Lisesi (Düzce) için hazırlandı.

### Sunucu Gerekmez — Mevcut Kütüphane Bilgisayarına Kurulur

Ayrı bir sunucu, bulut aboneliği ya da yeni bilgisayar almak gerekmez. FARABİ doğrudan okuldaki **mevcut kütüphane
bilgisayarına** (Pardus / Linux ya da Docker Desktop + WSL2 ile Windows) kurulur ve günlük kullanımda **internetsiz** çalışır:

- **Eski donanımda kanıtlandı:** Toplam yaklaşık 1,3 GB bellek sınırı ve 64 MB ekran kartı belleğiyle (VRAM) uyumludur.
  2008 model Intel Core 2 Duo işlemcili, 4 GB DDR2 bellekli, mekanik sabit diskli (HDD) ve Pardus 25.2 Xfce kurulu
  kütüphane bilgisayarında çalışması doğrulanmıştır.
- **MEB ağında kolay Docker kurulumu:** Okul ağında dış Docker depoları 503 veya SSL engeline takılırsa Docker doğrudan
  Pardus'un kendi deposundan kurulur: `sudo apt install -y docker.io docker-compose`
- **İsteğe bağlı okul ağı paylaşımı:** Aynı ağdaki diğer bilgisayar ve tabletler, kütüphane bilgisayarının yerel IP
  adresiyle Raf Bulucu'yu veya görevli ekranlarını açabilir; ayrı bir sunucu makineye ihtiyaç duyulmaz.

## Nasıl çalışır?

Bir kitabı ödünç vermek iki okutma sürer:

<p align="center"><img src="docs/assets/readme/steps.png" width="840" alt="Üç adım: barkod okuyucu öğrenci kartını okuyor, sonra kitabın etiketini okuyor, sonra kitabın son teslim tarihi görünüyor"></p>

1. **Öğrencinin kartı okutulur.** Kartları FARABİ hazırlar, okul yazıcısından basılır.
2. **Kitabın etiketi okutulur.** Barkodlu etiketler de FARABİ'den basılır.
3. **Kitap verilmiştir.** Son teslim tarihi ekranda çıkar, öğrenci de kendi sayfasında görür.

Kitap geri geldiğinde yalnızca etiketini okutmak yeter. O kitabı bekleyen başka biri varsa ekran bunu söyler.

## Kim ne görür?

### Teneffüste herkes: raf bulucu

Giriş yapmak gerekmez. Kitabın hangi rafta olduğunu ve müsait olup olmadığını gösterir, kitabı **kimin aldığını
göstermez**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/locator-dark.png">
    <img src="docs/assets/readme/locator-light.png" width="840" alt="Raf bulucuda “se” araması: dört kitabın kapağı, rafta ya da ödünçte olduğu ve raf kodu görünüyor">
  </picture>
</p>

### Kütüphane görevlisi: Dolaşım Masası

Ödünç verme ve geri alma tek ekrandadır. Barkod okuyucu yoksa okul numarası ve kitap numarası elle de yazılır.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/desk-dark.png">
    <img src="docs/assets/readme/desk-light.png" width="840" alt="Dolaşım Masası: seçili öğrenci, kitap okutma alanı ve az önce yapılan ödünç ile iade işlemi">
  </picture>
</p>

<table>
  <tr>
    <th width="40%">Öğrenci</th>
    <th width="60%">Kütüphaneci ve yönetici</th>
  </tr>
  <tr>
    <td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/phone-dark.png"><img src="docs/assets/readme/phone-light.png" width="250" alt="Öğrenci portalı: elindeki kitap, son teslim tarihi ve sırada beklediği kitap"></picture></td>
    <td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/reports-dark.png"><img src="docs/assets/readme/reports-light.png" width="400" alt="Raporlar: toplam eser, ödünçteki ve geciken kitap sayıları, aylık ödünç ve iade grafiği"></picture></td>
  </tr>
  <tr>
    <td valign="top">Okul numarası ve kart koduyla girer; elindeki kitapları, son teslim gününü ve okuduklarını görür.</td>
    <td valign="top">Kitap ve ödünç sayılarını, gecikenleri, dönem sonunda iade edilmemiş kitapları ve ayın okurlarını görür.</td>
  </tr>
</table>

<sub>Bütün ekranlar uygulamanın kendisindendir. Öğrenciler uydurma, kitaplar örnektir.</sub>

<details>
<summary><b>Diğer ekranlar</b></summary>

<br>

**Okuduklarım.** Öğrencinin okuyup iade ettiği kitaplar. Kapağı bulunmayan kitaba FARABİ kendisi kapak çizer.

![Öğrenci portalında Okuduklarım sayfası](docs/assets/student-read-books.png)

**Raflar.** Raflar topluca oluşturulur ve düzenlenir, her rafa QR etiketi basılır.

![Birimler sayfasında raf listesi ve QR etiket düğmesi](docs/assets/shelves-and-qr.png)

**Görünüm.** Kağıt, Gece ve AMOLED; her biri sekiz vurgu rengiyle.

![Kağıt, Gece ve AMOLED görünümleri yan yana](docs/assets/theme-engine.png)

</details>

## Özellikler

| Özellik | Ne yapar |
|---|---|
| **Hazır listeyle başlama** | Kitapları MEB'in ya da okulun kendi Excel başlıklarıyla, öğrencileri e-Okul listesinden alır. Aktarmadan önce önizleme gösterir; eser bilgileri sonradan düzenlenebilir. |
| **Kart ve etiket** | Öğrenci kartı, kitap barkod etiketi ve güncellenmiş A4 3×5 QR raf etiketlerini PDF olarak hazırlar. |
| **Rezervasyon** | Ödünçteki kitap için sıra tutar. Kitap dönünce sıradaki öğrenciye ayrılır. |
| **Süre ve sınır** | Ödünç süresini, süre uzatmayı ve kişi başına kitap sayısını okul belirler. Öğretmenlerin ayrı sınırı vardır. |
| **Raf düzeni ve DOS 20** | Standart Türkçe DOS 20 raf kategorileri (`810–819` Türk Edebiyatı, `820–899` Dünya Edebiyatı, `000–999`), otomatik Dewey raf önerisi, etiket okutarak rafa yerleştirme ve “Başka Rafa Taşı”. |
| **Teneffüs raf bulucu (Kiosk)** | Giriş gerektirmeden kategoriye veya ada göre kitap arar; kimin ödünç aldığını göstermez. |
| **Envanter sayımı** | Raflar barkodla sayılır; eksik, yanlış rafta ya da kayıtsız kitaplar ayrılır ve çevrimdışı Türkçe A4 PDF rapor alınır (`school_admin` ve `librarian`). |
| **Hasar, onarım ve kayıp** | Hasarlı kitabın onarım süreci izlenir, çevrimdışı Türkçe A4 PDF rapor alınır (`school_admin` ve `librarian`); kaybolan kitap öğrencinin üzerinden düşülür, bulunursa geri alınır. |
| **Raporlar** | Gecikenler ve dönem sonu iade edilmemiş kitaplar Excel, Ayın Okurları belgesi PDF olarak alınır. |
| **Görevli hesapları** | Yönetici, kütüphaneci ve görevli öğrenci yalnızca kendi işinin ekranlarını görür. En az 2 yönetici önerilir; son yönetici kilitlenirse sunucudan parola kurtarılabilir. |
| **Kitap kapakları** | Katalog listesinde gerçek kapak veya geometrik SVG kapak doğrudan görünür. Eksik kapaklar internetten aranır, bulunamazsa kendiliğinden çizilir. |
| **Otomatik yedek** | `farabi-backup` servisi crontab gerektirmeden her gün kendiliğinden yedek alır ve 14 gün saklar. |

**Bilmeniz gereken sınırlar:**

- Yalnızca okul ağına bağlı cihazlarda açılır; öğrenci evden giremez.
- Arayüz yalnızca Türkçedir. Telefon uygulaması yoktur, her şey tarayıcıda açılır.
- Öğrenci portaldan süre uzatamaz ve rezervasyon yapamaz; ikisi de masada yapılır.
- Barkodu telefon ya da tablet kamerasıyla okutmak için okul ağında HTTPS açılmalıdır (`--with-tls`). USB barkod
  okuyucuda buna gerek yoktur.
- Yedekler aynı bilgisayarda durur. Haftada bir USB belleğe kopyalayın.

## Kurulum

Kurulumu bir kez, tercihen okulun bilişim öğretmeni yapar. Sonrasında herkes yalnızca tarayıcı kullanır.

**Gerekenler:** kütüphane açıkken açık duran mevcut bir bilgisayar (Pardus 23/25, Debian 12 ya da Windows),
kurulum sırasında internet, bir yazıcı ve USB barkod okuyucu.

### Pardus 23 / 25 ve Debian 12

1. [Docker'ı kurun](docs/devir-kilavuzu.md#a-pardus-23--debian-12--linux) (MEB ağında dış Docker deposu 503 veya SSL hatası verirse doğrudan `sudo apt install -y docker.io docker-compose` kullanabilirsiniz).
2. FARABİ'yi indirip kurun:

   ```bash
   sudo apt-get install -y git
   git clone https://github.com/order-afk/farabi.git
   cd farabi
   bash scripts/ops/setup-pardus.sh
   ```

3. Okulunuzu ve ilk yöneticiyi tanımlayın. Komut Türkçe sorular sorar:

   ```bash
   docker compose -f docker-compose.lan.yml --env-file .env.lan exec farabi-api ./node_modules/.bin/tsx src/cli/create-school-admin.ts
   ```

4. Tarayıcıda, kurulumun sonunda yazan adresi açın: `http://<SUNUCU_IP>:8080`

İlk iş olarak ikinci bir yönetici hesabı ekleyin; biri okuldan ayrılırsa sistem sahipsiz kalmaz. Kitap ve öğrenci
listelerini aktarma, kart basma ve günlük kullanım [Okul Devir ve İşletim Kılavuzu](docs/devir-kilavuzu.md)'nda adım adım
anlatılır.

### Windows

Docker Desktop ve WSL2 (Ubuntu) ile çalışır. Komutlar aynıdır, ağ ayarı için birkaç ek adım vardır:
[Windows kurulumu](docs/devir-kilavuzu.md#b-windows-docker-desktop--wsl2).

### Güncelleme

Pardus masaüstünde **FARABİ Güncelle** simgesiyle tek tıkla güncelleyebilirsiniz ([tek sayfalık Güncelleme Rehberi](docs/guncelleme-rehberi.md)). İsterseniz uçbirimden `bash scripts/ops/update-pardus.sh` veya `git pull` sonrası kurulum komutunu çalıştırın. Betik önce yedek alır; güncelleme başarısız olursa eski sürüm yeniden açılır.

## Sık sorulanlar

**Ücretli mi?**<br>
Hayır. Üyelik, reklam ya da ücretli sürüm yoktur.

**İnternet gerekir mi?**<br>
Kurulumda, güncellemede ve kitap kapağı aranırken gerekir. Ödünç, iade ve raf arama okul ağında internetsiz çalışır.

**Öğrencinin hangi bilgileri tutulur?**<br>
Adı, soyadı, okul numarası, sınıfı ve şubesi ile kütüphane işlemleri. İçinde T.C. kimlik numarası ya da telefon gibi başka
bir sütun bulunan öğrenci listesi reddedilir.

**Öğrenci kartını kaybederse ne olur?**<br>
Kart iptal edilir ya da yenisi basılır. Eski kartın barkodu ve kodu o anda geçersiz olur.

**Yönetici parolasını unutursa?**<br>
Öbür yönetici sıfırlar. Hiçbir yönetici giremiyorsa parola sunucuda
[tek komutla](docs/devir-kilavuzu.md#yönetici-cli-komutları-appsfarabi-apisrccli) yenilenir.

**Önce örnek verilerle deneyebilir miyim?**<br>
Evet, kurulum komutunun sonuna `--with-demo-seed` ekleyin. Gerçek okul verisinin gireceği sunucuda bunu kullanmayın.

## Gizlilik ve güvenlik

- Bütün kayıtlar okuldaki sunucuda durur. Kapak aranırken dışarıya yalnızca ISBN ya da kitabın adı ve yazarı gider.
- Giriş istemeyen raf bulucu hiçbir kişisel bilgi göstermez. Okul yöneticisi dilerse onu tümüyle kapatır.
- Öğrenci kart kodları ve parolalar okunabilir hâlde saklanmaz. Art arda yanlış girişte bekleme süresi başlar.
- FARABİ yalnızca okul ağı için tasarlandı. Sunucuyu internete açmayın.

<details>
<summary><b>Teknik ayrıntılar</b></summary>

<br>

- Kart kodları tuzlu `scrypt`, parolalar Argon2id özetiyle saklanır. Yenileme çerezleri `HttpOnly`'dir ve her kullanımda
  değişir.
- Her okulun verisi `school_id` ile ayrılır; PostgreSQL kısıtları da bunu zorunlu kılar.
- Geçmiş kaydı olan öğrenci ve nüsha silinmez, pasife alınır (`is_active = false` / `deleted_at`).
- İçerik güvenlik ilkesi (CSP) yalnızca FARABİ'nin kendi dosyalarına izin verir. Günlüklerde kişisel veri bulunmaz.
- Okul ağına yalnızca `8080` (HTTPS açıksa `8443`) açılır; veritabanı ve API dışarıdan erişilemez.

</details>

## Yardım ve katkı

- **Günlük kullanımda takılırsanız** önce [kılavuza](docs/devir-kilavuzu.md) bakın. Kütüphane işleri adım adım,
  [sık yaşanan sorunlar](docs/devir-kilavuzu.md#26-sık-yaşanan-sorunlar-belirti--çözüm) çözümleriyle orada.
- **Hata ya da öneri için** [GitHub'da kayıt açın](https://github.com/order-afk/farabi/issues/new) (ücretsiz hesap gerekir).
  Kayıtları herkes görür: öğrenci adı, okul numarası ya da bunların göründüğü bir ekran görüntüsü eklemeyin.
- **Kod katkısı için** önce [AGENTS.md](AGENTS.md) dosyasındaki kuralları okuyun.

## Geliştirme

Tek depoda modüler monolit: ek mikroservis, Redis ya da Kafka yoktur. Sunucu yığını toplam yaklaşık 1,3 GB bellekle
sınırlıdır.

| Dizin | İçerik |
|---|---|
| `apps/farabi-api` | Fastify, TypeScript, Drizzle ORM, PostgreSQL 16, Zod; PDF ve Excel üretimi |
| `apps/farabi-web` | React, Vite, Tailwind CSS; dış yazı tipi, CDN ve sürekli animasyon yok |
| `packages/farabi-shared` | Ortak şemalar, barkod ve ISBN kuralları |
| `database` | Sıralı SQL geçişleri (`0000`–`0017`) ve sentetik örnek veri |
| `scripts/ops` | Kurulum, yedek, geri yükleme ve HTTPS betikleri |

Node.js 22 veya üzeri, pnpm 9.15 veya üzeri ve Docker Compose gerekir:

```bash
pnpm install --frozen-lockfile
pnpm db:up
pnpm lint && pnpm typecheck
pnpm --filter @farabi/shared test
```

API ve web sunucusunu ayrı uçbirimlerde başlatın: `pnpm dev:api` ve `pnpm dev:web`.

Bu sayfadaki resimler uygulamanın kendisinden, yalnızca sentetik veriyle üretilir. Arayüz değişince yenilemek için:

```bash
pnpm db:up
pnpm run screenshots:readme
```

**Belgeler**

- [Okul Devir ve İşletim Kılavuzu](docs/devir-kilavuzu.md): kütüphaneci ve bilişim öğretmeni için
- [Tek Sayfalık Güncelleme Rehberi](docs/guncelleme-rehberi.md): kütüphane bilgisayarı yanına asmalık
- [Okul ağı kurulumu](docs/lan-deployment.md): sunucu, yedek ve HTTPS ayrıntıları (İngilizce)
- [Sürüm notları](CHANGELOG.md) (İngilizce)
- [AGENTS.md](AGENTS.md): mimari kurallar ve katkı ilkeleri (İngilizce)

## Yasal uyarı ve lisans

FARABİ bağımsız bir projedir, Millî Eğitim Bakanlığı'nın resmî yazılımı değildir. Öğrenci verilerini KVKK'ya uygun işlemek,
sistemi kuran ve kullanan kurumun sorumluluğundadır.

[GNU Affero Genel Kamu Lisansı v3](LICENSE) ile dağıtılır: kullanabilir, değiştirebilir ve paylaşabilirsiniz. Değiştirdiğiniz
sürümü başkalarının kullanımına açarsanız kaynak kodunu da onlara sunmanız gerekir. Hiçbir garanti verilmez.
