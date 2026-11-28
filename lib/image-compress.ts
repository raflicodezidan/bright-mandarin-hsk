// Kompresi gambar avatar di sisi client (browser) sebelum dikirim ke server.
// - Membatasi dimensi maksimum (misal 256x256 px untuk foto profil/avatar).
// - Mengonversi ke format WebP berkualitas optimal (0.82) atau JPEG sebagai fallback.
// - Ukuran file berkurang drastis (biasanya dari 2-5 MB menjadi hanya 15-35 KB)
//   tanpa mengurangi ketajaman visual avatar di layar.

export async function compressAvatarImage(
  file: File,
  maxDimension = 256,
  quality = 0.82,
): Promise<{ blob: Blob; mime: string; ext: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Format gambar tidak didukung."));
      img.onload = () => {
        // Hitung scaling rasio dengan menjaga aspect ratio
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        // Gambar ke canvas
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          return reject(new Error("Canvas context tidak tersedia."));
        }

        // Smoothing tinggi
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, width, height);

        // Ekspor ke format webp
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve({ blob, mime: "image/webp", ext: "webp" });
            } else {
              // Fallback ke jpeg jika webp tidak didukung
              canvas.toBlob(
                (jpegBlob) => {
                  if (jpegBlob) {
                    resolve({ blob: jpegBlob, mime: "image/jpeg", ext: "jpg" });
                  } else {
                    reject(new Error("Gagal mengompres gambar."));
                  }
                },
                "image/jpeg",
                quality,
              );
            }
          },
          "image/webp",
          quality,
        );
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
