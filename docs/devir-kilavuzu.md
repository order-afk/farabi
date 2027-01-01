# FARABİ — Okul Devir ve İşletim Kılavuzu

Bu kılavuz, **FARABİ** okul kütüphanesi sisteminin geliştiriciden bağımsız olarak okul içinde işletilmesi, yedeklenmesi ve yeni görevlilere devredilmesi için hazırlanmıştır. Kılavuz iki bölümden oluşur:

- **Bölüm 1 — Kütüphaneci ve Görevli Kılavuzu:** Günlük kullanım, içe aktarım, raf, kart, sayım ve yıl sonu işleri.
- **Bölüm 2 — Teknik Devir ve Sunucu Kılavuzu (BTR Öğretmeni / İdare):** Kurulum (Pardus/Linux ve Windows Docker Desktop + WSL2), güncelleme, yedekleme, geri yükleme, HTTPS/sertifika, sorun giderme ve tek sayfalık devir teslim kontrol listesi.

> **Yazdırma Notu:** Bu belge A4 kâğıda doğrudan yazdırılacak biçimde sade tablolar ve numaralı adımlarla düzenlenmiştir. Özellikle en sondaki **Devir Teslim Kontrol Listesi** ayrı bir sayfa olarak yazdırılıp dosyalanabilir.
>
> **İlgili Teknik Belge:** Sunucu kurulum ayrıntıları için [docs/lan-deployment.md](lan-deployment.md) dosyasına da bakabilirsiniz.

---

## Bölüm 1 — Kütüphaneci ve Görevli Kılavuzu

### 1.1 Giriş Ekranı ve Menüler

Tarayıcıdan okul içi FARABİ adresini açın (genellikle `http://<SUNUCU_IP>:8080`, HTTPS açıksa `https://<SUNUCU_IP>:8443`). Giriş ekranında üç sekme bulunur:

| Sekme | Kimler Kullanır? | Ne ile Giriş Yapılır? |
| --- | --- | --- |
| **Görevli** | Okul Yöneticisi, Kütüphaneci, Görevli Öğrenci | Kullanıcı adı ve parola |
| **Öğretmen** | Öğretmenler | Kullanıcı adı ve parola |
| **Öğrenci** | Öğrenciler (salt okunur portal) | Okul numarası ve kart üzerindeki **6 haneli kart kodu** |

> Aynı giriş ekranının altında girişsiz **Teneffüs Raf Bulucu (Kiosk)** düğmesi de bulunur.

Sol menü, giriş yapan kişinin görevine göre değişir:

- **Okul Yöneticisi:** `Günlük İşlem` (`Dolaşım Masası`, `Ödünçler`, `Rezervasyonlar`), `Koleksiyon` (`Katalog`, `Öğrenciler`, `Öğretmenler`, `Birimler`, `Envanter Sayımı`, `Hasar & Onarım`), `Yönetim` (`Veri & Etiket`, `Raporlar`, `Görevliler`, `Ayarlar & Yedek`).
- **Kütüphaneci:** `Görevliler` hariç yukarıdaki tüm ekranlar (ayarlar ve yedek indirme salt okunurdur).
- **Görevli Öğrenci:** Yalnızca `Dolaşım Masası` ve `Barkod Sorgu`.
- **Öğretmen:** Yalnızca `Katalog` (salt okunur).
- **Öğrenci:** `Okuduklarım`, `Ödünç & Rezervasyonlarım`, `Okulda Popüler Kitaplar`.

Kendi parolanızı değiştirmek için sağ üst çubuktaki **Parola Değiştir** düğmesini kullanın. Çıkış için **Çıkış Yap** düğmesine basın.

> **Giriş Kilidi:** Aynı kullanıcı adı veya öğrenci okul numarasıyla art arda 5 hatalı giriş yapılırsa hesap 30 saniye beklemeye alınır. Her yeni hatada bekleme süresi ikiye katlanır (en fazla 5 dakika). Süre dolunca doğru parola veya kart koduyla yeniden deneyin.

---

### 1.2 Görevli ve Öğretmen Hesapları (İkinci Yönetici Kuralı)

#### Görevli Hesapları (`Yönetim → Görevliler`)

Bu ekranı yalnızca **Okul Yöneticisi** görür. **+ Yeni Görevli** düğmesiyle üç rolden biri açılır:

| Rol | Yapabildikleri |
| --- | --- |
| **Kütüphaneci** | Ödünç, katalog, öğrenci, öğretmen, birim, sayım, hasar ve rapor işlemlerini yapar. |
| **Görevli Öğrenci** | Yalnızca ödünç verir, iade alır ve barkod sorgular. |
| **Okul Yöneticisi** | Kütüphanecinin yaptığı her işi yapar; ayrıca okul ayarlarını, yedeği ve görevli hesaplarını yönetir. |

- **Parola kuralları:** Parolalar en az 8 karakter olmalı; en az bir büyük harf, bir küçük harf, bir rakam ve bir sembol (`!@#$%` vb.) içermelidir.
- **İkinci okul yöneticisi mutlaka ekleyin:** Okulda her zaman en az **iki etkin Okul Yöneticisi** bulundurun (örneğin okul müdürü/müdür yardımcısı ve kütüphaneden sorumlu öğretmen).
- **Parola sıfırlama:** Unutulan bir görevlinin parolasını listedeki **Parola Sıfırla** düğmesiyle sıfırlayın. Sistem tek seferlik geçici parola üretir; ilgili kişi ilk girişte kendi parolasını belirler.
- **Pasife alma ve yeniden etkinleştirme:** Görevden ayrılan kişinin kaydı silinmez, **Pasife Al** ile kapatılır (açık oturumları sonlanır). Gerektiğinde **Yeniden Etkinleştir** ile açılabilir.
- **Kendi hesabını kapatmama ve yöneticisiz kalmama kuralı:** Listede kendi adınızın yanında `(siz)` yazar ve kendi satırınızda **Parola Sıfırla** / **Pasife Al** düğmeleri bulunmaz. Kimse kendi hesabını pasife alamaz; bu sayede okul hiçbir zaman yöneticisiz kalmaz. Görevden ayrılacak yönetici için önce yeni yönetici eklenir, ardından yeni yönetici eski hesabı pasife alır.
- **Hiçbir yönetici giriş yapamıyorsa:** BTR öğretmeninden veya idareden Bölüm 2'deki sunucu kurtarma komutunu (`reset-admin-password.ts`) çalıştırmasını isteyin.

#### Öğretmen Hesapları (`Koleksiyon → Öğretmenler`)

**+ Yeni Öğretmen** düğmesiyle öğretmen giriş hesabı açılır. Öğretmenlerin unutulan parolaları **Parola Sıfırla** ile yenilenir; ayrılan öğretmen **Pasife Al** ile kapatılır (ödünç verilemez ve giriş yapamaz). Öğretmenlere verilebilecek azami kitap sayısı `Yönetim → Ayarlar & Yedek` altındaki **Öğretmen Ödünç Limiti** alanından belirlenir.

---

### 1.3 Öğrenci Listesi ve e-Okul Excel İçe Aktarma (`Koleksiyon → Öğrenciler`)

1. **Toplu Excel Aktar** düğmesine basın. İsterseniz önce **Örnek Excel Şablonu İndir** ile hazır `.xlsx` şablonunu alın.
2. **Dosya biçimi ve KVKK kuralı:** Yalnızca `.xlsx` dosyaları kabul edilir (en fazla 5 MB, 2.000 satır). **KVKK veri minimizasyonu gereği** dosyada yalnızca şu sütunlar bulunabilir:
   - **Okul No** (veya `Okul Numarası`, `Öğrenci No`, `Öğrenci Numarası`)
   - **Ad** ve **Soyad** (veya tek sütun **Ad Soyad** / `Adı Soyadı`)
   - **Sınıf / Şube** (veya ayrı **Sınıf** ve **Şube** sütunları)
   - **Fazladan sütun içeren** (ör. T.C. kimlik no, telefon, adres vb.) dosyalar **işlenmeden reddedilir**. e-Okul'dan aldığınız listede bu 4 bilgi dışındaki sütunları yüklemeden önce silin.
3. **Önizle** düğmesine basın. Tablo satırları **Yeni**, **Güncellenecek**, **Değişmeyen** ve **Hatalı** olarak ayırır. Sınıfı değişen öğrencilerin eski → yeni sınıfı gösterilir.
4. Aktarımı onaylayın. Aynı liste yeniden yüklendiğinde mevcut öğrenciler **okul numarasına göre** güncellenir; **aktif ödünçler ve mevcut kart kodları korunur**.
5. **Yıl sonu sınıf kapatma:** Mezun olan veya okuldan ayrılan sınıflar için **Sınıfı Pasife Al** düğmesini kullanın. Tek bir **Sınıf / Şube** ya da **Tüm Sınıf Düzeyi (örn. 12)** seçilebilir. Pasife alınan öğrencilerin kartları otomatik iptal edilir; geçmiş ödünç kayıtları silinmez.

Tekil öğrenci eklemek için **+ Yeni Öğrenci**, düzenlemek veya pasife almak için satırdaki işlem menüsünden **Düzenle / Pasife Al** seçeneğini kullanın.

---

### 1.4 Kitap Envanteri İçe Aktarma, Tekilleştirme ve Düzeltme

#### Toplu Kitap İçe Aktarma (`Yönetim → Veri & Etiket`)

1. Önce **Birimler** ekranında en az bir aktif birim (ör. `Ana Kütüphane`) oluşturduğunuzdan emin olun.
2. **1. MEB 6 Sütunlu Excel İçe Aktarım** bölümünde `.xlsx` dosyasını (en fazla 5 MB, 2.000 satır) ve **Hedef Birim** bilgisini seçin.
3. Sistem hem standart MEB başlıklarını hem de okulların kendi Excel başlıklarını tanır:

| Alan | Tanınan Başlık Örnekleri |
| --- | --- |
| **Demirbaş No** | `Demirbaş No`, `Demirbaş Numarası`, `Demirbaş`, `Demirbaş Kodu` |
| **ISBN** | `ISBN`, `ISBN 13`, `ISBN 10`, `ISBN No` |
| **Eser Adı** | `Eser Adı`, `Eser`, `Kitap Adı`, `Kitabın Adı`, `Kitap İsmi`, `Başlık` |
| **Yazar** | `Yazar`, `Yazarı`, `Yazar Adı`, `Yazar Adı Soyadı`, `Kitabın Yazarı`, `Yazarlar` |
| **Yayınevi** | `Yayınevi`, `Yayın Evi`, `Yayıncı`, `Basımevi` |
| **Yayın Yılı** | `Yayın Yılı`, `Yayın Tarihi`, `Basım Yılı`, `Basım Tarihi`, `Baskı Yılı`, `Yıl` |
| **Kitap Sayısı** | `Kitap Sayısı`, `Kitabın Sayısı`, `Kitap Adedi`, `Nüsha Sayısı`, `Adet`, `Miktar` *(satır başına en fazla 100)* |

> `Basım Sayısı` ve `Baskı Sayısı` sütunları nüsha sayısı olarak yorumlanmaz. Sadece eser adı ve yazar sütunu bile aktarım için yeterlidir; tanınmayan sütunlar önizlemede **Kullanılmayan sütunlar** altında listelenir.

4. **İçe Aktarım Türü** seçin:
   - **Yeni nüsha ekle:** Her satır için bir nüsha ekler (listede kitap sayısı sütunu varsa o kadar). Eser zaten kayıtlıysa aynı eserin altına yeni nüsha olarak bağlanır (eser çiftlenmez).
   - **Yalnızca mevcut eserleri güncelle (yeni nüsha ekleme):** Yeni nüsha veya yeni eser eklemez. Aynı listeyi düzelterek yeniden yüklediğinizde mevcut eserlerin eksik ISBN, yazar, yayınevi ve yayın yılı bilgilerini tamamlar.
5. **Önizle** düğmesine basın:
   - **Hatalı** satırlar aktarılmaz.
   - **Eksik bilgili** satırlar aktarılır; sonradan düzeltilip güncelleme moduyla yeniden yüklenebilir.
   - Demirbaş numarası boş olup okulda zaten kayıtlı bir eserle eşleşen satırlar varsa sistem sarı uyarı gösterir. Yeni kitap gelmediyse **Yalnızca mevcut eserleri güncelle** seçeneğine geçin.
6. Düğmeye basarak aktarımı tamamlayın.

#### Dışa Aktarım ve Kitap Barkod/Sırt Etiketi PDF

- **2. MEB Envanter Dışa Aktarım:** **MEB Excel İndir (.xlsx)** ile tüm aktif nüshaları MEB 6 sütunlu Excel dosyası olarak indirin.
- **3. Barkod ve Sırt Etiketi PDF:** Birim filtresi ve sayfa düzenini (`A4 3×8 — 24 Etiket (70×37 mm)` veya `A4 2×7 — 14 Etiket (Geniş)`) seçin. İsterseniz **Dewey ve yazar kodu sırt etiketini dahil et** kutusunu işaretleyin. Tek PDF en fazla **200 aktif nüsha** içerir.

#### Kitap ve Nüsha Düzeltme (`Koleksiyon → Katalog`)

1. Katalogdan kitabı bulun ve açın (isterseniz **Kamera** veya arama kutusuyla ISBN/başlık arayın).
2. Kitap künye bilgisini düzeltmek veya eksik ISBN eklemek için **Bilgileri Düzenle** düğmesine basın.
3. Kapak için **Kapak Yükle** veya ISBN varsa **ISBN'den Kapak Getir** düğmesini kullanın.
4. Yeni fiziksel kopya eklemek için **Nüsha Ekle** bölümünü kullanın (demirbaş no boş bırakılırsa otomatik üretilir).
5. Sadece bu eserin etiketleri için **Etiket PDF İndir**, eseri kullanımdan kaldırmak için **Materyali Pasife Al** düğmesine basın.
6. Kayıp olarak işaretlenmiş bir nüsha yeniden bulunursa nüsha satırındaki **Bulundu** düğmesiyle tekrar kullanıma alın.

---

### 1.5 Birim, Raf Düzeni, QR Etiket ve "Başka Rafa Taşı" (`Koleksiyon → Birimler`)

1. **Birim ekleme:** Üstteki formdan **Birim Adı** ve **Birim Türü** (`Ana Kütüphane`, `Şube`, `Arşiv`, `Depo`, `Sınıf Kitaplığı`) seçip **+ Birim Ekle** deyin. Pasif etmek için **Pasife Al** düğmesini kullanın.
2. **Toplu raf dizisi oluşturma (`A1–D4`):** Birim, başlangıç/bitiş harfi, ilk/son numara ve isteğe bağlı etiket öneki girip **Raf Dizisi Oluştur** deyin. Mevcut raf kodları atlanır.
3. **Tekil raf ekleme:** **Tekil Raf Ekle** formundan raf kodu (örn. `TARIH-1` veya `C3`) ve bölüm/konu etiketi girip **+ Raf Ekle** deyin.
4. **Raf açma/kapama ve konu etiketi:** Raf listesindeki **Aktif / Pasif** anahtarıyla rafı kapatıp açabilirsiniz. Pasif rafa yeni nüsha atanamaz ve bu raf kioskta görünmez. Konu açıklamasını değiştirmek için satırdaki **Etiket** düğmesini kullanın.
5. **Kitapları barkodla rafa yerleştirme:** **Kitapları Rafa Yerleştir** → hedef rafı seçin → **Okutmaya Başla** → kitapların kütüphane etiketlerini art arda okutun (isterseniz **Kamera** ile). Sistemde ödünçte görünen bir kitap okutulursa ekranda önce Dolaşım Masası'ndan iade almanız gerektiğine dair uyarı çıkar.
6. **QR raf etiketi basma:** **QR Raf Etiketi İndir (A4 PDF)** düğmesiyle aktif raflar için A4 sayfada **3×5 (15 adet)** QR raf etiketi indirilir.
   > **Önemli:** QR kodların içindeki bağlantılar, düğmeye bastığınız sıradaki tarayıcı adresini kullanır. Okul içi QR kod basarken FARABİ'yi `127.0.0.1` yerine okul ağ IP adresiyle (`http://<SUNUCU_IP>:8080`) açarak PDF indirin.
7. **Toplu raf işlemleri ve "Başka Rafa Taşı":** Listeden rafları işaretlediğinizde (veya **Grubu Seç** ile tüm sırayı/birimi seçtiğinizde) altta işlem çubuğu açılır: **Aktife Al**, **Pasife Al**, **Toplu Düzenle**, **Başka Rafa Taşı**, **Sil**, **Seçimi Kaldır**.
   - **Dolu raf doğrudan silinmez:** Silmek istediğiniz rafta kitap varsa sistem önce **Başka Rafa Taşı** seçeneğini sunar.
   - **Başka Rafa Taşı** ile seçili raflardaki tüm nüshalar (**ödünçte olanlar dâhil**) tek seferde hedef rafa taşınır. Hedef raf farklı birimdeyse nüshaların birimi de güncellenir. Birleştirilen kitaplar sonradan topluca geri ayrılamaz; hedef rafı dikkatle seçin.

---

### 1.6 Günlük Ödünç, İade ve Rezervasyon

#### Dolaşım Masası (`Günlük İşlem → Dolaşım Masası`)

USB HID klavye-barkod okuyucular ek sürücü gerektirmeden çalışır. HTTPS etkinse **Kamera** düğmesiyle tablet/telefon kamerasından da barkod okutabilirsiniz.

- **Ödünç Verme (2 okutma):**
  1. Öğrenci kartındaki barkodu okutun veya okul numarasını yazıp **Öğrenciyi Seç** deyin (öğretmen için **Öğretmene Ödünç Ver** düğmesini kullanın).
  2. Kitabın demirbaş barkodunu okutun ve gerekirse **Ödünç Ver** deyin.
- **Hızlı İade Alma (1 okutma):**
  1. **İade Al** bölümüne geçin.
  2. Kitabın demirbaş barkodunu okutun (istenirse kondisyonu seçin).
  3. Kitap için sırada rezervasyon varsa ekran **Rezerve Edildi — Ayırma Rafına Koyun** uyarısı gösterir; hasarlı işaretlenirse hasar kaydı açılır.

#### Ödünçler (`Günlük İşlem → Ödünçler`)

Filtrelerden **Gecikmiş**, **İade Edilenler** ve **Kayıp** listelerine geçiş yapılır. Her aktif satırda **Süre Uzat**, **İade Al** ve **Kayıp** düğmeleri bulunur.

#### Rezervasyonlar (`Günlük İşlem → Rezervasyonlar`)

Bekleyen sıralar ilk gelen önce alır (FIFO) kuralıyla işler. Durumlar: **Sırada Bekliyor**, **Teslime Hazır**, **Teslim Alındı**, **İptal Edildi**, **Süresi Doldu**. Hazır rezervasyonun bekleme süresi `Ayarlar & Yedek` altındaki **Rezervasyon Bekletme / Saat** alanından yönetilir.

---

### 1.7 Öğrenci Kartları, Salt-Okunur Portal ve Teneffüs Raf Bulucu (Kiosk)

#### Öğrenci Kartı Basımı, İptal ve Yenileme (`Koleksiyon → Öğrenciler`)

- Her kart A4 sayfaya **2×5 (10 adet)** yerleşir; üzerinde masada okutulan rastgele Code 128 barkod ve portala giriş için **6 haneli kart kodu** yer alır.
- **Toplu basım:**
  - Kartsız aktif tüm öğrenciler için: **Kartsızlara Kart Bas**.
  - Belirli bir sınıf/şube için: Sınıf/Şube seçip **Kart Bas** (düğme adı seçili sınıfa göre güncellenir).
  - Seçili öğrenciler için: Kutucukları işaretleyip **Seçili Kart Bas (N)**.
- **Tek geçerli kart kuralı:** Bir öğrencinin aynı anda **yalnızca bir geçerli kartı** olur. Kart yenilendiğinde (**Kartı Yenile & Bas** veya satır menüsündeki **Kartı Yenile ve Yeniden Bas**) eski kartın barkodu, eski 6 haneli kodu ve açık öğrenci oturumları anında geçersiz olur.
- **Kayıp kart iptali:** Satırdaki işlem menüsünden **Kartı İptal Et** seçin. Kartın barkodu ve giriş kodu iptal edilir; öğrenci kart durumu **Kart Yok / İptal** görünür. Yeni kart gerektiğinde yeniden basın.

#### Salt-Okunur Öğrenci Portalı

Öğrenci giriş ekranında **Öğrenci** sekmesini seçip **okul numarası** ve kartındaki **6 haneli kart kodu** ile giriş yapar. Yalnızca şu üç ekranı görür (değişiklik yapamaz):

- **Okuduklarım:** Okuyup iade ettiği kitaplar.
- **Ödünç & Rezervasyonlarım:** Üzerindeki kitapların teslim tarihleri ve rezervasyon sırası.
- **Okulda Popüler Kitaplar:** Okulda öne çıkan eserler.

Süre uzatma ve rezervasyon işlemleri öğrencinin talebiyle **kütüphane masasında** yapılır.

#### Girişsiz Teneffüs Raf Bulucu (Kiosk)

- **URL şablonu:**
  - Genel kiosk ekranı: `http://<SUNUCU_IP>:8080/?kiosk=<OKUL_KODU>`
  - Doğrudan bir rafı açma (QR raf etiketlerinin kullandığı adres): `http://<SUNUCU_IP>:8080/?kiosk=<OKUL_KODU>&shelf=<RAF_KODU>`
  - Ayrıca giriş ekranındaki **Teneffüs Raf Bulucu (Kiosk)** düğmesinden de açılır.
- **Kişisel veri gizliliği:** Kioskta ödünç alan öğrenci adı, numarası veya bağış notu **hiçbir zaman gösterilmez**. Kayıp, hasarlı, onarımda, ayıklanmış, rezerve ve ödünç verilemeyen nüshalar gizlenir. Seçili raf **Bu Rafta Mevcut** ve **Ödünçte** (yalnızca tahmini dönüş tarihiyle) olarak iki bölümde gösterilir.
- **Oturum güvenliği:** Kiosk açıldığında aynı tarayıcıda açık kalmış görevli/öğrenci oturumu sunucu onayıyla kapatılır.
- **Kapatma:** Okul Yöneticisi `Yönetim → Ayarlar & Yedek` altında **Girişsiz Teneffüs Raf Bulucu (Kiosk) ekranına izin ver (yalnızca katalog ve raf bilgisi)** kutusunun işaretini kaldırıp **Politikayı Kaydet** diyerek kiosku kapatabilir.

---

### 1.8 Yıl Sonu İşleri: Sayım, Hasar, Kayıp ve Raporlar

#### Fiziksel Envanter Sayımı (`Koleksiyon → Envanter Sayımı`)

1. **Yeni Sayım Başlat** düğmesine basın, başlık girin (örn. `2026 Yıl Sonu Sayımı`) ve **Sayım Kapsamı** seçin: **Tüm Kütüphane**, **Belirli Birim** veya **Belirli Raf**.
2. Raflardaki kitap etiketlerini USB barkod okuyucuyla (veya **Kamera** ile) art arda okutun. Gerekirse **Duraklat** / **Sürdür** ile ara verebilirsiniz.
3. Farkları beş sekmeden inceleyin:
   - **Tüm Okutmalar**
   - **Eksikler:** Seçip **Seçilenleri Kayıp İşaretle** ile kapatabilirsiniz.
   - **Yanlış Raf:** Seçip **Seçilenleri Rafa Taşı** / **Hedef Rafa Taşı** ile doğru rafa güncelleyebilirsiniz.
   - **Beklenmeyen:** Kayıp/ödünçte görünmesine rağmen rafta bulunan kitapları **Seçilenleri Bulundu Olarak Geri Al** / **Bulundu Olarak Geri Al** ile geri alabilirsiniz.
   - **Kayıtsız:** Sistemde bulunmayan barkodlar.
4. İş bitince **Sayımı Kapat** (veya vazgeçilirse **İptal Et**) deyin. **PDF Rapor** veya **Yazdır** ile sayım tutanağı çıktısı alın.

#### Hasar, Onarım ve Ayıklama (`Koleksiyon → Hasar & Onarım`)

1. **+ Yeni Hasar Kaydı** ile hasarlı nüshayı kaydedin (Dolaşım Masası'ndan veya eser detayındaki **Hasar Bildir** düğmesinden de açılabilir).
   - **Hasar Derecesi:** `Hafif`, `Orta`, `Ağır`
   - **Hasar Türü:** `Yırtık Sayfa`, `Sıvı / Su Hasarı`, `Sırt / Cilt Hasarı`, `Kapak Hasarı`, `Eksik Sayfa`, `Yazı / Karalama`, `Diğer`
   - **Başlangıç Durumu:** `Açık (Hasarlı)` veya `Onarımda`
   - **Gizlilik:** Hasar açıklamasına T.C. kimlik numarası veya telefon numarası yazmayın; sistem bu tür kayıtları reddeder.
2. Hasarlı veya onarımdaki nüsha ödünç verilemez ve kioskta görünmez. Kayıt ayrıntısından şu kararlarla güncellenir:
   - **Onarıma Al**
   - **Açık (Hasarlı) Duruma Döndür**
   - **Onarıldı — Kullanıma Al** → `Onarıldı Olarak Kapat` (sırada rezervasyon varsa ayırma rafı uyarısı çıkar)
   - **Ayıkla — Kullanım Dışı Bırak** → `Ayıkla ve Kapat` (nüsha `Ayıklanmış` olur, geçmiş korunur)
3. Dönem sonu dökümü için **PDF İndir** veya **Yazdır** düğmesini kullanın.

#### Kayıp Kitap Kapatma

1. `Günlük İşlem → Ödünçler` ekranında ilgili aktif ödünç satırındaki **Kayıp** düğmesine basın.
2. Açılan **Ödüncü Kayıp Olarak Kapat** penceresinde isteğe bağlı not girin (kişisel bilgi yazmayın) ve **Kayıp Olarak Kapat** deyin.
3. Kitap ödünç alanın üzerinden düşülür ve nüsha **Kayıp** olarak işaretlenir. Kitap sonradan bulunursa `Katalog` → ilgili eser → nüsha satırındaki **Bulundu** düğmesiyle yeniden kullanıma alınır.

#### Raporlar ve Ayarlar (`Yönetim → Raporlar`)

Beş sekme bulunur:

| Sekme | İçerik ve Çıktı |
| --- | --- |
| **Genel Bakış** | Toplam Eser, Toplam Nüsha, Aktif Ödünç, Gecikmiş Ödünç, Bekleyen Rezervasyon, Aktif Öğrenci, en çok ödünç alınan eserler ve son 6 ay grafiği |
| **Gecikmeler** | Geciken öğrenci ve öğretmen kitapları → **Gecikme Raporu (.xlsx)** |
| **Dönem Sonu İlişik Kesme** | Tüm okul veya sınıf/şube bazında iade edilmemiş kitap listesi → **Excel İndir (.xlsx)** |
| **Ayın Okurları** | En aktif sınıflar ve okurlar → **Ödül Özeti PDF İndir (A4)** |
| **Hasar & Onarım** | Hasar özeti → **Hasar Kayıtlarını Yönet**, **PDF İndir**, **Yazdır** |

`Yönetim → Ayarlar & Yedek` ekranında Okul Yöneticisi şu ayarları yönetir: **Okul Logosu** (PNG/JPEG/WebP, en fazla 128 KB; SVG desteklenmez), **Kütüphane Dolaşım Politikası** (`Öğrenci Ödünç Limiti`, `Öğretmen Ödünç Limiti`, `Ödünç Süresi / Gün`, `Maksimum Süre Uzatma`, `Rezervasyon Bekletme / Saat`, gecikmede engelleme, kiosk anahtarı), **Eksik Kapakları İnternetten Tamamla** (**Eksik Kapakları Ara** / **Duraklat** / **Devam Et** / **İptal Et**), **Okul Veri Yedeği (JSON)** (**Okul Yedeği İndir (.json)** — parola, oturum ve kart kodlarını içermez), **Sunucu yedeği** durumu ve **Son Denetim Kayıtları**.

---

## Bölüm 2 — Teknik Devir ve Sunucu Kılavuzu (BTR Öğretmeni / İdare İçin)

### 2.1 Mimari ve Bellek Bütçesi

Tüm servisler tek bir yalıtılmış Docker ağı (`farabi_internal`) içinde çalışır. Okul ağına yalnızca `farabi-web` (Nginx) açılır; PostgreSQL (`5432`) ve API (`3000`) dışarıya açılmaz.

| Servis | İmaj | Bellek Sınırı | Görev |
| --- | --- | --- | --- |
| `postgres` | `postgres:16-alpine` | `512m` | Veritabanı (`farabi_pgdata` kalıcı hacmi) |
| `farabi-api` | `node:22-alpine` | `512m` | Fastify API, PDF/Excel üretimi, dahili Türkçe fontlar |
| `farabi-web` | `nginx:1.27-alpine` | `128m` | Web arayüzü, `/api/` vekil sunucusu (`10m` yükleme sınırı) |
| `farabi-backup` | `postgres:16-alpine` | `128m` | Günlük otomatik `pg_dump` yedeği |

Toplam üst sınır yaklaşık **1,3 GB RAM**'dir. Docker günlükleri konteyner başına en fazla `5 × 10 MB` olarak döner ve kişisel veri içermez.

---

### 2.2 Kurulum ve Güncelleme

#### A) Pardus 23 / Debian 12 / Linux

1. **Docker ve OpenSSL kurulumu** (bir kez):

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl openssl
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/debian/gpg | sudo tee /etc/apt/keyrings/docker.asc > /dev/null
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"
```

Oturumu kapatıp yeniden açın.

2. **İlk kurulum** (proje ana klasöründen):

```bash
bash scripts/ops/setup-pardus.sh
```

İsteğe bağlı yerel HTTPS (kamera barkod okuma) için:

```bash
bash scripts/ops/setup-pardus.sh --with-tls
```

Betik; `.env.lan` yoksa güçlü rastgele anahtarlarla oluşturur (`chmod 600`; mevcut `.env.lan` korunur), imajları derler, `postgres` servisini başlatır, bekleyen SQL geçişlerini tek işlemde uygular (`migrate-db.sh`), tüm servisleri ayağa kaldırır, sağlık kontrollerini ve ilk günlük yedeği bekler. Test dışı canlı okulda `--with-demo-seed` **kullanmayın**.

3. **İlk okul ve ilk yönetici hesabını oluşturma** (yalnızca bir kez):

```bash
docker compose -f docker-compose.lan.yml --env-file .env.lan exec farabi-api ./node_modules/.bin/tsx src/cli/create-school-admin.ts
```

Komut Türkçe olarak okul kodu, okul adı, il, ilçe, yönetici kullanıcı adı, ad soyad ve parola (iki kez, ekranda gizli) ister. Veritabanında herhangi bir okul yöneticisi varsa (pasif veya demo dâhil) çalışmayı reddeder.

4. **Güvenlik duvarı (`ufw`):**

```bash
sudo ufw allow from 192.168.0.0/16 to any port 8080 proto tcp
sudo ufw allow from 10.0.0.0/8 to any port 8080 proto tcp
# HTTPS (--with-tls) kullanıyorsanız:
sudo ufw allow 8443/tcp
sudo ufw reload
```

`5432` ve `3000` portlarını açmayın.

5. **Yeni sürüme güncelleme:**

   - **Pardus masaüstünden tek tıkla güncelleme (önerilen):** Kütüphane görevlileri ve idareciler için yazdırılabilir tek sayfalık [Güncelleme Rehberi](guncelleme-rehberi.md) belgesini kullanın. Masaüstü kısayolunu bir kez kurmak için:
     ```bash
     bash scripts/ops/install-update-shortcut.sh
     ```
     Ardından masaüstündeki **FARABİ Güncelle** simgesi `scripts/ops/update-pardus.sh --pause` betiğini çalıştırır; mevcut HTTPS (`--with-tls`) ayarını otomatik algılar, güncelleme öncesi doğrulamaları ve yedeği alır, `git pull --ff-only` yapar ve servis sağlığını kontrol eder.

   - **Uçbirimden güncelleme:** Proje klasörünü güncelleyip aynı kurulum komutunu tekrar çalıştırın (HTTPS kullanıyorsanız `--with-tls` bayrağını unutmayın):

```bash
bash scripts/ops/setup-pardus.sh
# veya HTTPS açıksa:
bash scripts/ops/setup-pardus.sh --with-tls
```

Şema değişikliği varsa betik `farabi-api` servisini kısa süreliğine durdurur, `farabi-db-...-yukseltme-oncesi.dump` güvenlik yedeğini alır, yeni geçişleri tek işlemde uygular ve yeni sürümü başlatır. Geçiş başarısız olursa veritabanı eski hâlinde kalır ve önceki sürüm yeniden başlar.

> **Yapmayın:** Yalnızca `docker compose up -d --build` ile güncellemeyin; veritabanı geçişleri uygulanmaz ve API `The database schema is older than this version` hatasıyla açılmaz.
>
> **Nadir geçiş uyarısı (`Okullar arası raf bağlantısı bulundu`):** Bir nüsha başka okulun rafına veya bir raf başka okulun birimine bağlıysa (elle veritabanı müdahalesi sonucu) geçiş durur; bağlantılar düzeltilip `setup-pardus.sh` yeniden çalıştırılmalıdır.

#### B) Windows (Docker Desktop + WSL2)

`scripts/ops/*.sh` betikleri Linux araçlarını (`bash`, `openssl`, `sha256sum`, `stat`, `chmod`, `hostname -I`) kullanır. Windows'ta FARABİ'yi **Docker Desktop + WSL2 (Ubuntu)** içinde çalıştırın:

1. **Docker Desktop** ve **WSL2 Ubuntu** kurulu olmalıdır. Docker Desktop ayarlarında `Settings → Resources → WSL Integration` altından **Ubuntu** dağıtımını etkinleştirin.
2. Proje klasörünü Windows sürücüsü (`/mnt/c/...`) yerine **WSL2 dosya sistemi içinde** (örneğin `~/Farabi`) tutun. Bu, dosya izinlerinin (`chmod 600/700`, `backups/` sahipliği) ve disk performansının sorunsuz çalışmasını sağlar.
3. WSL2 Ubuntu uçbiriminde gerekli paketlerin bulunduğunu doğrulayın:
   ```bash
   sudo apt-get update && sudo apt-get install -y ca-certificates curl openssl
   ```
4. **Kurulum ve güncelleme:** Pardus ile birebir aynı komutları WSL2 Ubuntu uçbiriminden çalıştırın:
   ```bash
   bash scripts/ops/setup-pardus.sh
   # veya HTTPS için:
   bash scripts/ops/setup-pardus.sh --with-tls
   ```
   İlk okul yöneticisi (`create-school-admin.ts`), elle yedek (`backup-db.sh`) ve geri yükleme (`restore-db.sh`) komutları da WSL2 Ubuntu içinde aynıdır.
5. **WSL2 ağ ve IP adresi notu:** WSL2 içinde `hostname -I` komutu okul ağındaki IP yerine WSL'nin iç sanal IP'sini döndürür.
   - Windows ana makinenin okul ağı IP adresini (`ipconfig` çıktısındaki Ethernet/Wi-Fi IPv4 adresi) `.env.lan` içindeki `CORS_ORIGINS` satırına ekleyin.
   - `--with-tls` kullanıyorsanız `setup-pardus.sh --with-tls` tamamlandıktan sonra sunucu sertifikasını gerçek okul ağı IP'siyle yeniden üretin ve `farabi-web` konteynerini yeniden başlatın:
     ```bash
     bash scripts/ops/setup-lan-tls.sh --ip <WINDOWS_OKUL_AG_IP>
     docker compose -f docker-compose.lan.yml -f docker-compose.lan.tls.yml --env-file .env.lan restart farabi-web
     ```
   - Sonraki `setup-pardus.sh --with-tls` çalıştırmaları mevcut sertifika SAN listesinde WSL2 iç IP'sini arayıp sertifikayı yeniden üretebilir; güncellemeden sonra yukarıdaki iki komutu tekrar uygulayın.
6. **Windows Güvenlik Duvarı:** Diğer okul bilgisayarlarının erişebilmesi için Windows Defender Güvenlik Duvarı → **Gelen Kurallar** bölümünden TCP `8080` (HTTPS açıksa ayrıca `8443`) portuna yalnızca yerel ağ için izin verin; `5432` ve `3000` portlarını açmayın.
7. **Yedekleri dışarı kopyalama:** WSL2 içindeki `~/Farabi/backups/` klasörüne Windows Dosya Gezgini'nde `\\wsl$\Ubuntu\home\<KULLANICI>\Farabi\backups` yoluyla erişip haftalık USB yedeğini alabilirsiniz.
8. **Otomatik başlangıç:** Docker Desktop ayarlarında oturum açılışında başlatmayı açın ve servislerin `restart: unless-stopped` ile ayağa kalktığını doğrulayın.

---

### 2.3 Betikler, CLI Komutları ve Ortam Değişkenleri

#### Operasyon Betikleri (`scripts/ops/`)

| Betik | Bayraklar | Görevi |
| --- | --- | --- |
| `scripts/ops/setup-pardus.sh` | `[--with-demo-seed] [--with-tls]` | Kurulum ve güvenli sürüm güncelleme |
| `scripts/ops/update-pardus.sh` | `[--check \| --dry-run] [--yes] [--pause] [--with-tls \| --no-tls]` | Güvenli tek tıkla güncelleme (ön kontrol, ön yedek, TLS algılama, sağlık kontrolü) |
| `scripts/ops/install-update-shortcut.sh` | `[--desktop-dir <DİZİN>] [--repo-dir <DİZİN>]` | Pardus Xfce masaüstüne **FARABİ Güncelle** kısayolunu kurar |
| `scripts/ops/backup-db.sh` | `[--gunluk \| --etiket <ad>]` | Doğrulanmış `pg_dump` yedeği ve `.sha256` özeti üretir |
| `scripts/ops/restore-db.sh` | `<yedek.dump> [--yes] [--guvenlik-yedegi-alma]` | Yedeği ayrı veritabanında doğrulayıp tek adımda yerine koyar |
| `scripts/ops/setup-lan-tls.sh` | `[--ip <LAN_IP>] [--force]` | Yerel kök CA ve sunucu sertifikası üretir, `.env.lan` dosyasını günceller |
| `scripts/ops/migrate-db.sh` | `[--kullanilmayan-kopya <db_adi>]` | Bekleyen SQL geçişlerini tek işlemde uygular (normalde otomatik çağrılır) |
| `scripts/ops/verify-lan-stack.sh` | — | Yalıtılmış uçtan uca duman testi (`SMOKE_PORT`, varsayılan `18080`) |

#### Yönetici CLI Komutları (`apps/farabi-api/src/cli/`)

| Amaç | Komut (proje ana klasöründen) |
| --- | --- |
| İlk okul ve ilk yönetici | `docker compose -f docker-compose.lan.yml --env-file .env.lan exec farabi-api ./node_modules/.bin/tsx src/cli/create-school-admin.ts` |
| Hiçbir yönetici giremezse parola kurtarma | `docker compose -f docker-compose.lan.yml --env-file .env.lan exec farabi-api ./node_modules/.bin/tsx src/cli/reset-admin-password.ts` |

`reset-admin-password.ts` etkin okul yöneticilerinin kullanıcı adlarını listeler, seçilen hesaba tek seferlik geçici parola üretir, önceki parola ve açık oturumları sonlandırır ve işlemi **Ayarlar & Yedek → Son Denetim Kayıtları** listesine yazar. Kullanıcı ilk girişte kendi parolasını belirler.

#### Ortam Değişkenleri (`.env.lan` ve Betik Değişkenleri)

| Değişken | Varsayılan / Örnek | Açıklama |
| --- | --- | --- |
| `FARABI_PORT` | `8080` | Web arayüzü HTTP portu |
| `FARABI_TLS_PORT` | `8443` | İsteğe bağlı HTTPS portu (`--with-tls`) |
| `TZ` | `Europe/Istanbul` | Sunucu ve yedek zaman dilimi |
| `POSTGRES_DB` / `POSTGRES_USER` | `farabi` / `farabi` | Dahili PostgreSQL veritabanı ve kullanıcı |
| `POSTGRES_PASSWORD` | *(otomatik üretilir)* | Güçlü rastgele veritabanı parolası |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | *(otomatik üretilir)* | Birbirinden farklı, en az 32 karakterlik imzalama anahtarları |
| `CORS_ORIGINS` | `http://localhost:8080,http://127.0.0.1:8080` | Sunucunun yerel ağ IP adresini içerir (IP değişirse güncelleyin) |
| `TRUST_PROXY` | `true` | Yalnızca dahili Nginx konteynerine güvenir |
| `COOKIE_SECURE` | `false` (HTTP) / `true` (HTTPS) | `--with-tls` açıldığında `true` yapılır |
| `AUTH_RATE_LIMIT_MAX` | `15` *(API yedeği: `10`)* | IP başına pencere içindeki giriş denemesi sınırı |
| `AUTH_RATE_LIMIT_WINDOW_MS` | `60000` | Giriş hız sınırı penceresi (ms) |
| `BOOK_METADATA_ONLINE` | `true` | `false` yapılırsa internetten kapak/bilgi aranmaz |
| `GOOGLE_BOOKS_API_KEY` | *(boş)* | İsteğe bağlı Google Books API anahtarı |
| `COVER_BACKFILL_CONCURRENCY` | `3` *(en fazla `5`)* | Aynı anda aranan kitap sayısı (en fazla saniyede 1 başlatır) |
| `BACKUP_RETENTION_DAYS` | `14` | Eski yedeklerin saklanma süresi (gün) |
| `BACKUP_DIR` | `./backups` | Yedek klasörünün yolu (Compose ve betiklerde) |
| `COMPOSE_FILE` / `TLS_COMPOSE_FILE` / `ENV_FILE` / `COMPOSE_PROJECT_NAME` | *(otomatik)* | Betiklerde isteğe bağlı yol/proje geçersiz kılma |
| `TLS_DIR` | `./docker/tls` | `setup-lan-tls.sh` sertifika dizini |
| `SMOKE_PORT` | `18080` | `verify-lan-stack.sh` geçici test portu |

> `.env.lan` dosyasında değişiklik yaptıktan sonra `bash scripts/ops/setup-pardus.sh` komutunu (HTTPS açıksa `--with-tls` ile) yeniden çalıştırın.

---

### 2.4 Otomatik Günlük Yedekleme ve Yedekten Geri Yükleme

#### Otomatik Yedek Nasıl Çalışır?

`farabi-backup` konteyneri FARABİ ile birlikte başlar ve durur; `crontab` kurmaya **gerek yoktur**.

- Geceleri kapatılan bir sunucuda açılıştan hemen sonra o günün ilk yedeğini alır (`backup-db.sh --gunluk`).
- Sürekli açık sunucuda gece yarısından sonraki bir saat içinde çalışır.
- Hata alırsa bir saat sonra yeniden dener.

> Eski bir kurulumdan `crontab` içinde `backup-db.sh` satırı kaldıysa `crontab -e` ile kaldırabilirsiniz (kalırsa yalnızca aynı gün ikinci bir yedek daha alır).

#### Yedek Konumu ve Doğrulama

- **Konum:** Proje klasörü altındaki `./backups/` (`chmod 700`).
- **Dosyalar:** `farabi-db-YYYY-MM-DD_HHMMSS.dump` (`chmod 600`, `pg_restore --list` ile doğrulanmış) ve eşleşen `.sha256` özet dosyası.
- **Saklama:** Etiketsiz günlük/elle yedek çalıştığında `BACKUP_RETENTION_DAYS` (varsayılan `14`) günden eski yedekler (yükseltme ve geri yükleme öncesi alınanlar dâhil) temizlenir.
- **Yönetim ekranından kontrol:** Okul Yöneticisi `Ayarlar & Yedek` sayfasının en üstünde son yedeğin tarihini ve yaşını görür. Kayıtlı yedek yoksa veya son yedek **75 saatten** eskiyse tüm sayfalarda `Ayarlar & Yedek` menü öğesinin yanında **`!`** uyarısı çıkar. Uzun tatillerden sonra ilk yedekle uyarı kendiliğinden kaybolur.
- **Uçbirimden kontrol:**
  ```bash
  ls -lh backups/
  docker compose -f docker-compose.lan.yml --env-file .env.lan logs farabi-backup
  ```
- **Elle yedek alma** (ör. büyük bir Excel aktarımından önce):
  ```bash
  bash scripts/ops/backup-db.sh
  ```
- **Haftalık harici USB kopyası:**
  ```bash
  ls -t backups/farabi-db-*.dump* | head -n 2 | xargs -I{} cp "{}" /media/$USER/FARABI_YEDEK/
  ```

#### Adım Adım Yedekten Geri Yükleme

1. Diskte mevcut veritabanı, yüklenecek yedek ve güvenlik yedeğini aynı anda tutacak kadar boş alan olduğundan emin olun.
2. Yedek dosyasının adını kontrol edin: `ls -lh backups/`
3. Geri yükleme komutunu çalıştırın:
   ```bash
   bash scripts/ops/restore-db.sh backups/farabi-db-YYYY-MM-DD_HHMMSS.dump
   ```
4. Betik sırasıyla:
   - Eşleşen `.sha256` dosyasını doğrular.
   - Açık onay ister; devam etmek için büyük harfle **`EVET`** yazın.
   - Yedeği ayrı bir geçici veritabanına yükleyip eksik geçişleri uygular (bu sırada FARABİ kullanımda kalır).
   - `farabi-api` servisini durdurup mevcut veritabanının `farabi-db-...-geri-yukleme-oncesi.dump` güvenlik yedeğini alır.
   - İki veritabanını tek adımda yer değiştirir, eskiyi temizler ve `farabi-api` servisini başlatır.
5. İşlem bittiğinde `Ayarlar & Yedek` uyarısının güncellenmesi için hemen yeni bir yedek alın:
   ```bash
   bash scripts/ops/backup-db.sh
   ```

> Geri alma gerekirse oluşan `farabi-db-...-geri-yukleme-oncesi.dump` dosyasını aynı komutla geri yükleyebilirsiniz. Mevcut veritabanı yedeklenemeyecek kadar bozuksa yalnızca o durumda `--guvenlik-yedegi-alma` bayrağını ekleyin (bozuk veritabanı silinmez, farklı bir adla saklanır).

---

### 2.5 Yerel Ağ HTTPS / Kök Sertifika ve Kapak Çekme Dış Erişimi

#### HTTPS / Yerel Kök Sertifika Kurulumu (`--with-tls`)

Tarayıcılar kamerayı (`Kamera` düğmeleri) yalnızca **HTTPS** veya `localhost` üzerinde açar. Yerel HTTPS'i etkinleştirmek için:

```bash
bash scripts/ops/setup-pardus.sh --with-tls
```

- `.env.lan` içinde `COOKIE_SECURE=true` yapılır.
- `http://<LAN_IP>:8080` istekleri `https://<LAN_IP>:8443` adresine geçici yönlendirilir (302). Sunucunun kendisindeki `http://127.0.0.1:8080` yönlendirilmez.
- Kiosk bağlantıları (`/?kiosk=...`) ve basılı raf QR kodları HTTP üzerinden sertifikasız çalışmaya devam eder; ancak aynı tarayıcı daha önce HTTPS kullandıysa oturumu güvenle kapatabilmek için HTTPS'e geçer.
- Üretilen özel anahtarlar `docker/tls/` altındadır ve depoya eklenmez. Dağıtılacak tek dosya **`docker/tls/farabi-lan-ca.crt`** kök sertifikasıdır:
  - **Pardus / Debian:** Dosyayı `/usr/local/share/ca-certificates/farabi-lan-ca.crt` konumuna kopyalayıp `sudo update-ca-certificates` çalıştırın (Chrome/Chromium için gerekirse Ayarlar → Gizlilik ve güvenlik → Güvenlik → Sertifikaları yönet → **Yetkililer**).
  - **Windows:** `farabi-lan-ca.crt` dosyasını açın → **Sertifika Yükle** → **Yerel Makine** → **Tüm sertifikaları aşağıdaki depoya yerleştir** → **Güvenilen Kök Sertifika Yetkilileri**.
  - **Android:** `Ayarlar → Güvenlik → Şifreleme ve kimlik bilgileri → Sertifika yükle → CA sertifikası` yolundan `farabi-lan-ca.crt` dosyasını seçin.
- HTTPS'i kapatmak için `.env.lan` içinde `COOKIE_SECURE=false` yapıp `bash scripts/ops/setup-pardus.sh` komutunu `--with-tls` olmadan çalıştırın.

#### İsteğe Bağlı Kapak Çekme ve MEB Ağı Notu

Eksik kitap kapakları tarayıcıdan değil, yalnızca **sunucu** tarafından arka planda aranır; öğrenci veya okul verisi gönderilmez.

- **İnternetsiz kullanım:** Tüm kütüphane işlevleri çalışır; kapağı olmayan kitaplarda çevrimdışı geometrik kapak gösterilir. Kapatmak için `.env.lan` içinde `BOOK_METADATA_ONLINE=false` yapıp `setup-pardus.sh` çalıştırın.
- **MEB ağı / güvenlik duvarı izinleri (giden HTTPS `443`):**
  - Open Library (anahtarsız çalışır): `openlibrary.org`, `covers.openlibrary.org`, `archive.org`, `*.archive.org`
  - Google Books (yalnızca `GOOGLE_BOOKS_API_KEY` tanımlıysa gerekir): `www.googleapis.com`, `books.google.com`, `books.googleusercontent.com`
- **Hız ve duraklatma:** Open Library saniyede bir isteğe izin verdiğinden 1.400 kitaplık bir kapak araması en az 25 dakika sürer. Kaynak erişilemezse veya MEB filtresi engellerse iş kendini duraklatır; ağ erişimi açıldığında **Ayarlar & Yedek → Eksik Kapakları İnternetten Tamamla → Devam Et** ile sürdürülür.

---

### 2.6 Sık Yaşanan Sorunlar (`Belirti → Çözüm`)

| Belirti | Çözüm |
| --- | --- |
| Diğer bilgisayarlar `http://<SUNUCU_IP>:8080` adresini açamıyor | Konteynerleri kontrol edin (`docker compose -f docker-compose.lan.yml --env-file .env.lan ps`). Sunucu güvenlik duvarında `8080/tcp` (HTTPS açıksa `8443/tcp`) iznini açın. Sunucu IP'si değiştiyse `.env.lan` içindeki `CORS_ORIGINS` satırını güncelleyin. |
| Giriş yapılıyor ama sayfa yenilenince oturum kapanıyor | HTTPS kullanmıyorsanız `.env.lan` içinde `COOKIE_SECURE=false` olmalıdır; HTTPS kullanıyorsanız adresi `https://<SUNUCU_IP>:8443` üzerinden açın ve `farabi-lan-ca.crt` sertifikasını cihaza kurun. Ardından `setup-pardus.sh` çalıştırın. |
| `Kamera` düğmesi açılmıyor veya sertifika uyarısı çıkıyor | Kamera erişimi yalnızca HTTPS veya `localhost` üzerinde çalışır. `--with-tls` ile kurulum yapın, `docker/tls/farabi-lan-ca.crt` kök sertifikasını istemciye kurun (WSL2/çoklu IP ortamında `--ip <OKUL_AG_IP>` kullanın). |
| `Ayarlar & Yedek` yanında `!` uyarısı görünüyor | Son doğrulanmış yedek 75 saatten eski veya hiç alınmamış (uzun tatil sonrası da görünür). Sunucuda `bash scripts/ops/backup-db.sh` çalıştırın; hata verirse `docker compose -f docker-compose.lan.yml --env-file .env.lan logs farabi-backup` ve boş disk alanını kontrol edin. |
| Güncelleme sonrası API açılmıyor (`The database schema is older than this version`) | `docker compose up -d --build` yerine `bash scripts/ops/setup-pardus.sh` (HTTPS açıksa `--with-tls` ile) çalıştırarak bekleyen SQL geçişlerini uygulayın. |
| Hiçbir okul yöneticisi giriş yapamıyor / çok fazla hatalı deneme | Hatalı deneme kilidi varsa ekranda gösterilen süre (en fazla 5 dakika) kadar bekleyin. Yönetici parolası kaybedildiyse `reset-admin-password.ts` komutunu çalıştırın; girişten sonra ikinci bir yönetici hesabı oluşturun. |

---

### 2.7 Tek Sayfalık Devir Teslim Kontrol Listesi (İlk Gün)

*Tarih:* `____.____.20____` · *Okul:* `______________________________` · *Okul Kodu:* `__________________`

*Teslim Eden:* `_______________________` · *Teslim Alan:* `_______________________`

- [ ] **Sunucu ve klasör:** FARABİ'nin kurulu olduğu bilgisayar, sabit/güncel LAN IP adresi (`http://<IP>:8080`, HTTPS varsa `https://<IP>:8443`), proje klasörü yolu ve `.env.lan` dosyasının konumu not edildi. *(`.env.lan` dosyasını e-posta/sohbet ile paylaşmayın.)*
- [ ] **Servis sağlığı:** `docker compose -f docker-compose.lan.yml --env-file .env.lan ps` çıktısında `postgres`, `farabi-api`, `farabi-web` ve `farabi-backup` çalışıyor; `5432` ve `3000` portları okul ağına kapalı.
- [ ] **İki okul yöneticisi:** `Yönetim → Görevliler` ekranında en az **iki etkin Okul Yöneticisi** tanımlı; ayrılacak kişinin hesabı yeni yönetici tarafından pasife alınmaya hazır (veya alındı).
- [ ] **Kendi parolaları:** Yeni yönetici ve kütüphaneci kendi parolalarını **Parola Değiştir** ile belirledi; eski görevli hesapları ve görevli öğrenci hesapları gözden geçirildi.
- [ ] **Yedek doğrulama:** `Ayarlar & Yedek` ekranında `!` uyarısı yok ve `backups/` klasöründe son güne ait `.dump` + `.sha256` dosyaları görülüyor.
- [ ] **Haftalık USB yedeği:** Şifreli harici USB bellek teslim alındı, yeri belirlendi ve bir kopya alınıp doğrulandı.
- [ ] **Geri yükleme ve kurtarma bilgisi:** `scripts/ops/restore-db.sh` ve `reset-admin-password.ts` komutlarının hangi klasörden çalıştırılacağı uygulamalı olarak gösterildi.
- [ ] **HTTPS / Kamera (varsa):** `docker/tls/farabi-lan-ca.crt` dosyası yedeklendi ve gerekli cihazlara kuruldu; kütüphane bilgisayarı ve telefon/tablette kamera taraması denendi.
- [ ] **Donanım ve günlük iş:** USB barkod okuyucuyla örnek ödünç/iade denendi; `Dolaşım Masası`, `Öğrenciler`, `Veri & Etiket` ve `Birimler` ekranları kontrol edildi.
- [ ] **Kiosk ve öğrenci kartı:** Teneffüs bilgisayarı veya raf QR kodu ile `/?kiosk=<OKUL_KODU>` açıldı; yalnızca **Bu Rafta Mevcut** / **Ödünçte** (kişisel veri olmadan) bilgisinin göründüğü doğrulandı.
- [ ] **Kapak dış erişimi (varsa):** MEB ağında kapak çekme açıksa çalıştığı kontrol edildi; kapalı olacaksa `BOOK_METADATA_ONLINE=false` ayarının yeri not edildi.
- [ ] **Eski cron kontrolü:** Sunucuda eski sürümlerden kalma `crontab` içinde `backup-db.sh` satırı olmadığı doğrulandı (`crontab -l`).

*Teslim Eden İmza:* `_____________________` · *Teslim Alan İmza:* `_____________________`
