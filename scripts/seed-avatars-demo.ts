import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import type { Database } from "../lib/supabase/database.types";

function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    try {
      process.loadEnvFile(file);
      return;
    } catch {}
  }
}

// Bikin gambar SVG sederhana yang di-encode ke JPEG/PNG/WebP buffer
// untuk dijadikan avatar simulasi yang tajam dan super hemat data (~1-2 KB)
function createSvgAvatar(text: string, bgColor: string, textColor = "#FFFFFF"): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <rect width="128" height="128" fill="${bgColor}" rx="12"/>
    <text x="64" y="74" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="44" font-weight="bold" fill="${textColor}" text-anchor="middle" dominant-baseline="middle">${text}</text>
  </svg>`;
  return Buffer.from(svg, "utf-8");
}

async function main() {
  loadEnv();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diisi.");
  }

  const supabase = createClient<Database>(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log("Membuat dan mengunggah foto profil kompresi untuk Owner, Guru, dan Murid...");

  const usersToUpdate = [
    // Owner / Admin
    { username: "admin", text: "OW", bg: "#18181B", role: "admin" },
    // Guru
    { username: "rafli_teacher", text: "RZ", bg: "#9E2A2B", role: "teacher" },
    { username: "chen_laoshi", text: "CW", bg: "#1B5E3A", role: "teacher" },
    // Murid
    { username: "koko", text: "KO", bg: "#2563EB", role: "student" },
    { username: "budi.santoso", text: "BS", bg: "#D97706", role: "student" },
    { username: "michelle.tan", text: "MT", bg: "#059669", role: "student" },
  ];

  for (const u of usersToUpdate) {
    const profileRes = await supabase
      .from("profiles")
      .select("id, avatar_path")
      .eq("username", u.username)
      .maybeSingle();

    if (!profileRes.data) {
      console.log(`User ${u.username} tidak ditemukan, lewati.`);
      continue;
    }

    const userId = profileRes.data.id;
    const svgBuffer = createSvgAvatar(u.text, u.bg);
    const avatarPath = `avatars/${randomUUID()}.svg`;

    // Upload ke bucket question-media
    const uploadRes = await supabase.storage
      .from("question-media")
      .upload(avatarPath, svgBuffer, {
        contentType: "image/svg+xml",
        upsert: true,
      });

    if (uploadRes.error) {
      console.error(`Gagal upload avatar untuk ${u.username}:`, uploadRes.error.message);
      continue;
    }

    // Update avatar_path di profile
    await supabase
      .from("profiles")
      .update({ avatar_path: avatarPath })
      .eq("id", userId);

    console.log(`✓ Avatar foto profil dipasang untuk @${u.username} (${u.role}) -> ${avatarPath}`);
  }

  console.log("Selesai memasang avatar contoh!");
}

main().catch(console.error);
