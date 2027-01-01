# FARABİ — Tek Tıkla Güncelleme Rehberi

*Bu sayfayı A4 kâğıda yazdırıp kütüphane bilgisayarının yanına asabilirsiniz.*

---

## 1. Ne Zaman Güncellenir?

- Güncellemeyi **gün sonunda** veya **kütüphane boşken** yapın.
- Öğrencilere **ödünç verme / iade alma** işlemi sürerken çalıştırmayın.
- Güncelleme sırasında bilgisayarın **internete bağlı** olması gerekir (günlük ödünç/iade işinde internet gerekmez).

---

## 2. Nasıl Güncellenir?

1. Masaüstündeki **FARABİ Güncelle** simgesine **çift tıklayın**.
2. Açılan siyah pencerede yeni sürüm bilgisi görünür. Ekranda *"Güncellemeyi başlatmak istiyor musunuz? (E/h):"* sorusu çıktığında klavyeden **`E`** harfine ve **`Enter`** tuşuna basın.
   - *Ekranda **"FARABİ zaten güncel"** yazıyorsa yapılacak bir şey yoktur; `Enter` tuşuna basıp pencereyi kapatabilirsiniz.*
3. Sistem önce **otomatik yedek alır**, ardından yeni sürümü kurar.
4. Bu işlem eski okul bilgisayarlarında **5–10 dakika** sürebilir. **Pencereyi kapatmayın ve bilgisayarı kapatmayın.**

---

## 3. Bittiği Nasıl Anlaşılır?

- Pencerenin en altında **"FARABİ güncellemesi başarıyla tamamlandı!"** mesajı ve yeni sürüm numarası görünür.
- `Enter` tuşuna basarak pencereyi kapatın.
- Açık olan tarayıcıda (Chrome / Firefox) **`F5`** tuşuna basarak sayfayı yenileyin.
- Ekranın **sol alt köşesindeki sürüm numarasının** güncellendiğini kontrol edin.

---

## 4. Sorun Çıkarsa Ne Yapılır?

- **Endişelenmeyin:** Güncelleme başlamadan önce tüm verileriniz otomatik olarak yedeklenir.
- Ekranda kırmızı veya hata içeren bir mesaj çıkarsa **pencereyi kapatmadan önce ekranın fotoğrafını çekin** ve **BTR öğretmenine** veya **sorumlu idareciye** iletin.
- **MEB ağı** güncelleme sunucusunu engellerse (*"Güncelleme sunucusuna ulaşılamadı"* uyarısı):
  - Mevcut verileriniz ve çalışan program **hiç etkilenmez**.
  - Bir cep telefonunun **USB internet paylaşımını** geçici olarak bilgisayara bağlayıp **FARABİ Güncelle** simgesine tekrar çift tıklayabilirsiniz.

---

<sub>**BTR Öğretmeni / Yönetici Tek Seferlik Kurulum Notu:** Masaüstü kısayolunu oluşturmak için Pardus uçbiriminde `bash ~/Farabi/scripts/ops/install-update-shortcut.sh` komutunu bir kez çalıştırın. Ayrıntılı teknik bilgi ve yedekten geri yükleme adımları için `docs/devir-kilavuzu.md` belgesine bakın.</sub>
