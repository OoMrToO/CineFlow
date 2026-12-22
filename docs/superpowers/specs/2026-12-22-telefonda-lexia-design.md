# Telefonda LeXia: tasarım

Tarih: 22 Aralık 2026 · Durum: onay bekliyor

## Amaç

TV'deki LeXia'nın görünümünü ve günlük listelerini iPhone'a getirmek. Telefonda ne izleyeceğini bulursun, dizilerini bölüm bölüm takip edersin ve yasal kaynaktan izlersin.

Tek kullanıcı içindir, dili Türkçedir. Hesap ve ücretli servis yoktur.

## Yaklaşımlar

| Yol | Artısı | Eksisi |
|---|---|---|
| **A. CineFlow'u LeXia'ya dönüştürmek (seçilen)** | iPhone'da zaten açılıyor, ücretsiz, arama ve oynatıcı hazır | Safari'nin sınırlarına bağlı |
| B. Sıfırdan web uygulaması | Temiz başlangıç | Çalışan parçalar yeniden yazılır |
| C. Gerçek iPhone uygulaması | Sistem özelliklerine tam erişim | Mac ister, kalıcı kurulum yıllık 99 dolar |

A, sohbette önerilen ve üzerinde "tamam" denen yol. TV'deki LeXia Android için yazıldığından kodu taşınmaz, görünümü ve listeleri kullanılır.

## Ekranlar

```
┌──────────────────────┐
│  (büyük görsel)      │
│  FİLM LOGOSU         │
│  2026 · 145 dk · 7,8 │
│  [Fragman] [Listem]  │
├──────────────────────┤
│ İzlemeye devam et    │
│ Top 10 Film          │
│ Top 10 Dizi          │
│ Vizyonda             │
│ Platformlara gelenler│
│ Yerli                │
│ Ücretsiz izle        │
├──────────────────────┤
│ Ana Sayfa  Ara Listem│
└──────────────────────┘
```

### Ana sayfa
- En üstte Günün Filmi: günlük listenin ilk filmi, varsa kendi logosuyla.
- Boş raf gösterilmez. "İzlemeye devam et" ilk kayıttan sonra çıkar.
- "Platformlara gelenler" en yeniden eskiye sıralanır, kartta platformun adı yazar.
- TMDB anahtarı olmadan dolar. Karşılama ekranı yerine, anahtar gereken yerde kısa bir açıklama ve Ayarlar düğmesi çıkar.

### Film ve dizi sayfası
- Logo, puan, süre, yaş sınırı, konu, fragman, oyuncular, benzerler.
- "Nerede izlenir?" bölümü Türkiye'deki platformları gösterir.
- Günlük listedeki içerikler anahtarsız açılır. Anahtar varsa bilgiler TMDB'den tamamlanır.
- Listede olmayan içerikler, arama ve bölüm listesi anahtar ister.
- Dizilerde sezon seçilir, bölümler adı, görseli ve "izledim" işaretiyle listelenir.

### İzleme takibi
- Kaldığın yer film ya da bölüm başına ayrı tutulur.
- %90'ı geçen "izlendi" sayılır. Dizide sıradaki yayınlanmış bölüm önerilir.
- Başka bir platformda izlediğin bölümü elle "izledim" yaparsın.
- "İzlemeye devam et" rafında her yapımdan tek kart olur: "S1 B5 · 20 dk kaldı" ya da "Sıradaki: S1 B6".

### Ücretsiz izle
- Elle seçilmiş, tek tek denenmiş kısa bir listedir: resmî YouTube kanallarındaki tam film ve bölümler ile Internet Archive'daki serbest filmler.
- Kanal izin veriyorsa uygulamanın içinde, vermiyorsa YouTube'da açılır.
- Günlük listedeki Tabii ve puhutv yapımları da burada görünür ve platformunda açılır. Kartta "üyelik gerekebilir" yazar.
- Denenmemiş içerik rafa konmaz. Uygun içerik bulunmazsa raf görünmez.

### Kalanlar
- Arama, Listem, fragman, kendi video adresin ve Stremio tipi eklentiler bugünkü gibi çalışır.
- Uygulamanın adı ve simgesi LeXia olur.

## Düzeltilecek hatalar
1. Dizilerde kaldığın yer bölümler arasında karışıyor.
2. Kapatılan detay, "Listeme ekle"ye basınca geri açılıyor.
3. Aramada yıl yazarken imleç film adı kutusuna atlıyor.

## Kapsam dışı
- İzinsiz yayın toplayan kaynaklar ve onları çalıştıran eklentiler.
- TV ile ortak Listem (sonraki adım adayı), telefondan TV yönetimi, bildirim, App Store sürümü.
- `LeXia-Launc` deposunda herhangi bir değişiklik.

## Olmaması gerekenler
- Yavaş açılan ana sayfa.
- Yarım kalan ya da kırpılan Türkçe yazılar.
- Güncellemeden sonra kaybolan listeler.

## Teknik kararlar
- `web/` altında, bugünkü gibi derleme adımı ve bağımlılık olmadan sürer.
- **Günlük liste:** `https://raw.githubusercontent.com/OoMrToO/LeXia-Launc/main/pick.json`. Tarayıcıdan okunabildiği denendi (`access-control-allow-origin: *`). Boyutu yaklaşık 3,7 MB.
  - Son iyi kopya Cache API'de tutulur, `localStorage` bu boyuta uygun değil. Önce kopya gösterilir, yenisi arkadan alınır.
  - Kopya yoksa ve liste alınamazsa, anahtar varsa TMDB rafları, yoksa "Yeniden dene" gösterilir.
  - Alanlar: `picks`, `top10`, `top10tv`, `cinema`, `platforms` (`provider`, `added`), `local`. Beklenmeyen ya da eksik alan rafı atlatır, sayfayı bozmaz.
- **Yeni parçalar:** `daily.js` (liste okuma ve dönüştürme), `progress.js` (izleme takibi), `free.js` ile `free.json` (ücretsiz raf). Ekran çizimi `app.js`'te kalır.
- **Kayıtlar:** `cineflow.*` anahtarları değişmez, mevcut listeler korunur. Takip anahtarı filmde `movie:ID`, dizide `tv:ID:SEZON:BÖLÜM`. Bölümü belli olmayan eski dizi kaydı geçmişte kalır, süresi hiçbir bölüme uygulanmaz.
- **Bölümler:** TMDB `tv/{id}/season/{n}`, sezon açılınca istenir.
- **Çevrimdışı:** Uygulama kabuğunun önbellek sürümü yükseltilir, yeni dosyalar listesine eklenir.
- **Güvenlik:** Dışarıdan gelen her yazı kaçışlanır, bağlantılar yalnızca `https` olur.
- Nuvio'dan kod alınmaz, bu yüzden lisans değişikliği gerekmez.

## Kontrol
- Yeni parçalar ve üç hata için otomatik testler yazılır, mevcut testler geçmeye devam eder.
- iPhone boyutunda, anahtarlı ve anahtarsız durumlar ile bağlantısız açılış denenir. Anahtarlı durum örnek yanıtlarla denenir.
- Ücretsiz raftaki her bağlantı tek tek açılır.
- Gerçek iPhone'da oynatma ve ana ekrana ekleme kullanıcı tarafından denenir.

## Yayın
Çalışma geliştirme dalında kalır. `main` dalına geçince site kendiliğinden yayınlandığı için, `main`'e yalnızca kullanıcı onayıyla geçilir.

## Internet Archive denemesi
Kamu malı olarak işaretlenmiş üç filmin (ör. "His Girl Friday", 1940) H.264 MP4 dosyası var ve `https` ile veriliyor. iPhone bu biçimi destekler, ama gerçek cihazda henüz denenmedi.

- Bakılan dosyalar 480p ve İngilizce. Türkçe altyazı görülmedi, kartta "İngilizce" yazar.
- Lisans etiketini yükleyen kişi girdiği için, rafa konacak her filmin serbest olduğu ayrıca doğrulanır.
