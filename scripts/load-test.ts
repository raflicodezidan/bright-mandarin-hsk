import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/supabase/database.types";

/**
 * Load test lokal: membuat akun murid sementara (prefix `lt`), menautkannya ke
 * guru yang ditugaskan pada tes, lalu menjalankan skenario siswa secara paralel.
 *
 * Pemakaian:
 *   npx tsx scripts/load-test.ts --users 20 --base-url http://localhost:3001
 *
 * Opsi: --users <1-100>, --base-url <url>, --test-id <uuid>, --keep.
 * Untuk 100 user, Supabase Auth membatasi ~30 login per 5 menit per IP.
 * Gunakan --login-batch-size 25 --login-batch-delay-ms 330000 agar login
 * bertahap, lalu semua skenario tetap dijalankan bersamaan.
 * Tanpa --keep, akun uji dihapus otomatis (termasuk relasi guru-murid).
 * Jalankan terhadap build produksi (`next build` + `next start`), bukan dev
 * server, agar hasil tidak didominasi kompilasi on-demand.
 */

type TestUser = {
  id: string;
  username: string;
  email: string;
  password: string;
};

type Sample = {
  endpoint: string;
  ms: number;
  status: number;
  ok: boolean;
};

type Options = {
  users: number;
  baseUrl: string;
  testId: string | null;
  keep: boolean;
  loginBatchSize: number;
  loginBatchDelayMs: number;
};

function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    try {
      process.loadEnvFile(file);
      return;
    } catch {
      // lanjut ke file berikutnya
    }
  }
}

function parseArgs(): Options {
  const args = process.argv.slice(2);
  let users = 20;
  let baseUrl = "http://localhost:3000";
  let testId: string | null = null;
  let keep = false;
  let loginBatchSize = 0;
  let loginBatchDelayMs = 330_000;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--users") {
      const value = Number(args[i + 1]);
      if (!Number.isInteger(value) || value < 1 || value > 100) {
        throw new Error("--users harus bilangan bulat 1-100.");
      }
      users = value;
      i += 1;
    } else if (arg === "--base-url") {
      baseUrl = args[i + 1]?.replace(/\/$/, "") ?? baseUrl;
      i += 1;
    } else if (arg === "--test-id") {
      testId = args[i + 1] ?? null;
      i += 1;
    } else if (arg === "--login-batch-size") {
      const value = Number(args[i + 1]);
      if (!Number.isInteger(value) || value < 1 || value > 100) {
        throw new Error("--login-batch-size harus bilangan bulat 1-100.");
      }
      loginBatchSize = value;
      i += 1;
    } else if (arg === "--login-batch-delay-ms") {
      const value = Number(args[i + 1]);
      if (!Number.isInteger(value) || value < 0) {
        throw new Error("--login-batch-delay-ms harus bilangan bulat >= 0.");
      }
      loginBatchDelayMs = value;
      i += 1;
    } else if (arg === "--keep") {
      keep = true;
    } else {
      throw new Error(`Argumen tidak dikenal: ${arg}`);
    }
  }

  return { users, baseUrl, testId, keep, loginBatchSize, loginBatchDelayMs };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[index];
}

function report(samples: Sample[]) {
  const groups = new Map<string, Sample[]>();
  for (const sample of samples) {
    const list = groups.get(sample.endpoint) ?? [];
    list.push(sample);
    groups.set(sample.endpoint, list);
  }

  const rows = Array.from(groups.entries()).map(([endpoint, list]) => {
    const durations = list.map((item) => item.ms).sort((a, b) => a - b);
    const errors = list.filter((item) => !item.ok).length;
    return {
      endpoint,
      count: list.length,
      errors,
      p50: Math.round(percentile(durations, 50)),
      p95: Math.round(percentile(durations, 95)),
      p99: Math.round(percentile(durations, 99)),
      max: Math.round(durations[durations.length - 1] ?? 0),
    };
  });

  rows.sort((a, b) => a.endpoint.localeCompare(b.endpoint));

  console.log("\nHasil load test");
  console.log(
    "Endpoint".padEnd(42) +
      "N".padStart(4) +
      "Err".padStart(6) +
      "p50".padStart(8) +
      "p95".padStart(8) +
      "p99".padStart(8) +
      "Max".padStart(8),
  );
  console.log("-".repeat(84));
  for (const row of rows) {
    console.log(
      row.endpoint.slice(0, 41).padEnd(42) +
        String(row.count).padStart(4) +
        String(row.errors).padStart(6) +
        `${row.p50}ms`.padStart(8) +
        `${row.p95}ms`.padStart(8) +
        `${row.p99}ms`.padStart(8) +
        `${row.max}ms`.padStart(8),
    );
  }

  const total = samples.length;
  const errors = samples.filter((item) => !item.ok).length;
  console.log("-".repeat(84));
  console.log(
    `Total request: ${total}, error: ${errors}, tingkat error: ${
      total === 0 ? 0 : Math.round((errors / total) * 100)
    }%`,
  );
}

async function createUsers(
  admin: ReturnType<typeof createClient<Database>>,
  count: number,
  domain: string,
  testId: string,
): Promise<TestUser[]> {
  const runId = Date.now().toString(36).slice(-6);
  const password = "LoadTest12345";
  const created: TestUser[] = [];

  // Akun uji hanya bisa memulai tes bila terhubung ke guru yang ditugaskan
  // pada tes tersebut (lihat student_can_access_test).
  const { data: assignments } = await admin
    .from("test_assignments")
    .select("teacher_id")
    .eq("test_id", testId)
    .limit(1);
  const teacherId = assignments?.[0]?.teacher_id ?? null;

  for (let i = 1; i <= count; i += 1) {
    const suffix = `${runId}${String(i).padStart(2, "0")}`;
    const username = `lt${suffix}`.slice(0, 30);
    const email = `${username}@${domain}`;

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { username },
    });

    if (error || !data.user) {
      throw new Error(`Gagal membuat akun uji ${username}: ${error?.message ?? "tidak diketahui"}`);
    }

    const { error: profileError } = await admin.from("profiles").insert({
      id: data.user.id,
      username,
      full_name: `Load Test ${String(i).padStart(2, "0")}`,
      role: "student",
      is_active: true,
    });

    if (profileError) {
      await admin.auth.admin.deleteUser(data.user.id);
      throw new Error(`Gagal membuat profil ${username}: ${profileError.message}`);
    }

    if (teacherId) {
      const { error: linkError } = await admin.from("teacher_students").insert({
        teacher_id: teacherId,
        student_id: data.user.id,
      });

      if (linkError) {
        await admin.auth.admin.deleteUser(data.user.id);
        throw new Error(`Gagal menautkan ${username} ke guru: ${linkError.message}`);
      }
    }

    created.push({ id: data.user.id, username, email, password });
  }

  return created;
}

async function cleanupUsers(
  admin: ReturnType<typeof createClient<Database>>,
  users: TestUser[],
) {
  if (users.length === 0) return;
  console.log(`\nMenghapus ${users.length} akun uji...`);
  for (const user of users) {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) {
      console.error(`Gagal menghapus ${user.username}: ${error.message}`);
    }
  }
}

async function loginUser(
  url: string,
  anonKey: string,
  email: string,
  password: string,
): Promise<{ cookie: string; client: ReturnType<typeof createServerClient<Database>> }> {
  const jar = new Map<string, string>();
  const client = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return Array.from(jar, ([name, value]) => ({ name, value }));
      },
      setAll(cookies) {
        for (const { name, value } of cookies) jar.set(name, value);
      },
    },
  });

  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);

  const cookie = Array.from(jar, ([name, value]) => `${name}=${value}`).join("; ");
  return { cookie, client };
}

async function timedFetch(
  endpoint: string,
  url: string,
  init: RequestInit,
  samples: Sample[],
  expected: (status: number) => boolean = (status) => status >= 200 && status < 400,
): Promise<Response> {
  const started = performance.now();
  let status = 0;
  let ok = false;
  try {
    const response = await fetch(url, { ...init, redirect: "manual" });
    status = response.status;
    ok = expected(status);
    return response;
  } catch {
    ok = false;
    throw new Error(`Request gagal: ${endpoint}`);
  } finally {
    samples.push({
      endpoint,
      ms: performance.now() - started,
      status,
      ok,
    });
  }
}

async function pickTest(
  admin: ReturnType<typeof createClient<Database>>,
  requestedId: string | null,
): Promise<{ id: string; title: string; level: number; questionCount: number }> {
  if (requestedId) {
    const { data, error } = await admin
      .from("tests")
      .select("id, title, level, status")
      .eq("id", requestedId)
      .maybeSingle();
    if (error || !data) throw new Error("Tes yang diminta tidak ditemukan.");
    const { count } = await admin
      .from("questions")
      .select("id", { count: "exact", head: true })
      .eq("test_id", data.id);
    return { id: data.id, title: data.title, level: data.level, questionCount: count ?? 0 };
  }

  const { data: tests, error } = await admin
    .from("tests")
    .select("id, title, level, status")
    .eq("status", "open")
    .order("updated_at", { ascending: false });

  if (error || !tests || tests.length === 0) {
    throw new Error("Tidak ada tes berstatus open untuk diuji.");
  }

  let best = tests[0];
  let bestCount = 0;
  for (const test of tests) {
    const { count } = await admin
      .from("questions")
      .select("id", { count: "exact", head: true })
      .eq("test_id", test.id);
    if ((count ?? 0) > bestCount) {
      best = test;
      bestCount = count ?? 0;
    }
  }

  return { id: best.id, title: best.title, level: best.level, questionCount: bestCount };
}

async function pickMediaPath(
  admin: ReturnType<typeof createClient<Database>>,
  testId: string,
): Promise<string | null> {
  const { data: questions } = await admin
    .from("questions")
    .select("image_path, audio_path")
    .eq("test_id", testId);

  for (const question of questions ?? []) {
    if (question.image_path) return question.image_path;
    if (question.audio_path) return question.audio_path;
  }

  const { data: test } = await admin
    .from("tests")
    .select("listening_audio_path, student_pdf_path")
    .eq("id", testId)
    .maybeSingle();

  return test?.listening_audio_path ?? test?.student_pdf_path ?? null;
}

type AnswerPlanItem = { questionId: string; optionId: string };

async function pickAnswerPlan(
  admin: ReturnType<typeof createClient<Database>>,
  testId: string,
): Promise<AnswerPlanItem[]> {
  const { data: questions } = await admin
    .from("questions")
    .select("id, question_type")
    .eq("test_id", testId)
    .eq("question_type", "multiple_choice")
    .order("position");

  const plan: AnswerPlanItem[] = [];
  for (const question of questions ?? []) {
    const { data: options } = await admin
      .from("question_options")
      .select("id")
      .eq("question_id", question.id)
      .order("label")
      .limit(1);
    if (options?.[0]) {
      plan.push({ questionId: question.id, optionId: options[0].id });
    }
  }

  return plan;
}

async function main() {
  loadEnv();
  const options = parseArgs();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const domain = process.env.STUDENT_EMAIL_DOMAIN ?? "students.brightmandarin.local";

  if (!url || !anonKey || !serviceKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, dan SUPABASE_SERVICE_ROLE_KEY wajib diisi di .env.local.",
    );
  }

  const admin = createClient<Database>(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const test = await pickTest(admin, options.testId);
  const mediaPath = await pickMediaPath(admin, test.id);
  const answerPlan = await pickAnswerPlan(admin, test.id);
  const samples: Sample[] = [];
  const created: TestUser[] = [];

  console.log("Load test Bright Mandarin HSK");
  console.log(`Base URL : ${options.baseUrl}`);
  console.log(`Tes      : ${test.title} (HSK ${test.level}, ${test.questionCount} soal)`);
  console.log(`Media    : ${mediaPath ?? "tidak ada"}`);
  console.log(`Jawaban  : ${answerPlan.length} soal pilihan ganda disimulasikan`);
  console.log(`User     : ${options.users} akun uji`);
  console.log("");

  let interrupted = false;
  const handleInterrupt = async () => {
    if (interrupted) return;
    interrupted = true;
    console.log("\nDihentikan. Membersihkan akun uji...");
    if (!options.keep) await cleanupUsers(admin, created);
    process.exit(130);
  };
  process.once("SIGINT", () => {
    void handleInterrupt();
  });
  process.once("SIGTERM", () => {
    void handleInterrupt();
  });

  try {
    console.log("Membuat akun uji...");
    created.push(...(await createUsers(admin, options.users, domain, test.id)));

    const runLogins = (batch: TestUser[]) =>
      Promise.all(
        batch.map(async (user) => {
          const started = performance.now();
          try {
            const session = await loginUser(url, anonKey, user.email, user.password);
            samples.push({
              endpoint: "auth: login",
              ms: performance.now() - started,
              status: 200,
              ok: true,
            });
            return { user, ...session };
          } catch (error) {
            samples.push({
              endpoint: "auth: login",
              ms: performance.now() - started,
              status: 0,
              ok: false,
            });
            console.error(`Login gagal ${user.username}:`, error instanceof Error ? error.message : error);
            return null;
          }
        }),
      ).then((results) =>
        results.filter((item): item is NonNullable<typeof item> => item !== null),
      );

    const sessions: Awaited<ReturnType<typeof runLogins>> = [];
    if (options.loginBatchSize > 0) {
      const batchSize = options.loginBatchSize;
      console.log(
        `Login bertahap: ${batchSize} per batch, jeda ${Math.round(options.loginBatchDelayMs / 1000)} detik.`,
      );
      for (let start = 0; start < created.length; start += batchSize) {
        const batch = created.slice(start, start + batchSize);
        console.log(
          `Login batch ${Math.floor(start / batchSize) + 1}/${Math.ceil(created.length / batchSize)}...`,
        );
        sessions.push(...(await runLogins(batch)));
        if (start + batchSize < created.length) {
          await new Promise((resolve) => setTimeout(resolve, options.loginBatchDelayMs));
        }
      }
    } else {
      console.log("Login paralel...");
      sessions.push(...(await runLogins(created)));
    }

    if (sessions.length === 0) {
      throw new Error("Semua login gagal, load test dihentikan.");
    }

    console.log(`Login berhasil: ${sessions.length}/${created.length}`);
    console.log("Menjalankan skenario siswa paralel...");

    await Promise.all(
      sessions.map(async ({ user, cookie, client }) => {
        try {
          const startStarted = performance.now();
          const { data: startData, error: startError } = await client.rpc(
            "start_attempt",
            { p_test_id: test.id },
          );
          samples.push({
            endpoint: "rpc: start_attempt",
            ms: performance.now() - startStarted,
            status: startError ? 500 : 200,
            ok: !startError,
          });
          if (startError) {
            console.error(`Gagal start ${user.username}: ${startError.message}`);
            return;
          }

          const attemptId = startData?.[0]?.attempt_id;
          if (!attemptId) {
            console.error(`Attempt tidak terbentuk untuk ${user.username}.`);
            return;
          }

          await timedFetch(
            "GET /tests",
            `${options.baseUrl}/tests`,
            { headers: { cookie } },
            samples,
          );

          await timedFetch(
            `GET /tests/{id}`,
            `${options.baseUrl}/tests/${test.id}`,
            { headers: { cookie } },
            samples,
          );

          await timedFetch(
            `GET /tests/{id}/take`,
            `${options.baseUrl}/tests/${test.id}/take`,
            { headers: { cookie } },
            samples,
          );

          for (const answer of answerPlan) {
            const saveStarted = performance.now();
            const { error: saveError } = await client.rpc("save_answer", {
              p_attempt_id: attemptId,
              p_question_id: answer.questionId,
              p_option_id: answer.optionId,
            });
            samples.push({
              endpoint: "rpc: save_answer",
              ms: performance.now() - saveStarted,
              status: saveError ? 500 : 200,
              ok: !saveError,
            });
            if (saveError) {
              console.error(`Gagal simpan jawaban ${user.username}: ${saveError.message}`);
            }
          }

          if (mediaPath) {
            await timedFetch(
              "GET /api/media",
              `${options.baseUrl}/api/media?path=${encodeURIComponent(mediaPath)}`,
              { headers: { cookie } },
              samples,
              (status) => status === 302,
            );
          }

          const submitStarted = performance.now();
          const { error: submitError } = await client.rpc("submit_attempt", {
            p_attempt_id: attemptId,
          });
          samples.push({
            endpoint: "rpc: submit_attempt",
            ms: performance.now() - submitStarted,
            status: submitError ? 500 : 200,
            ok: !submitError,
          });
          if (submitError) {
            console.error(`Gagal submit ${user.username}: ${submitError.message}`);
          }
        } catch (error) {
          console.error(`Skenario gagal ${user.username}:`, error instanceof Error ? error.message : error);
        }
      }),
    );

    report(samples);
  } finally {
    if (!options.keep) {
      await cleanupUsers(admin, created);
    } else {
      console.log(`\nAkun uji dipertahankan (${created.length}).`);
      for (const user of created) console.log(`- ${user.username} (${user.id})`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
