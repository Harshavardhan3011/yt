import "server-only";
import { randomUUID } from "node:crypto";

// Uploads go to a public Supabase Storage bucket. The secret key never leaves the server.
const BUCKET = "pavani-media";
let bucketReady = false;

function base() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Supabase storage is not configured");
  return { url: url.replace(/\/$/, ""), key };
}

async function ensureBucket() {
  if (bucketReady) return;
  const { url, key } = base();
  const res = await fetch(`${url}/storage/v1/bucket/${BUCKET}`, { headers: { apikey: key, authorization: `Bearer ${key}` } });
  if (res.status === 200) {
    bucketReady = true;
    return;
  }
  const create = await fetch(`${url}/storage/v1/bucket`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true, file_size_limit: 52428800 }),
  });
  if (!create.ok && create.status !== 409) throw new Error(`Could not create storage bucket: ${await create.text()}`);
  bucketReady = true;
}

const TYPES: Record<string, string[]> = {
  image: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"],
  video: ["video/mp4", "video/webm", "video/quicktime"],
  pdf: ["application/pdf"],
};

export async function uploadFile(file: File, folder: string, opts: { maxMB?: number; kinds?: ("image" | "video" | "pdf")[] } = {}) {
  const kinds = opts.kinds ?? ["image"];
  const allowed = kinds.flatMap((k) => TYPES[k]);
  if (!allowed.includes(file.type)) throw new Error(`Unsupported file type (${file.type || "unknown"}).`);
  const max = (opts.maxMB ?? 8) * 1024 * 1024;
  if (file.size > max) throw new Error(`File is larger than ${opts.maxMB ?? 8} MB.`);
  await ensureBucket();
  const { url, key } = base();
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
  const path = `${folder.replace(/[^a-zA-Z0-9/_-]/g, "")}/${randomUUID()}.${ext}`;
  const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${path}`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": file.type, "x-upsert": "false", "cache-control": "31536000" },
    body: Buffer.from(await file.arrayBuffer()),
  });
  if (!res.ok) throw new Error(`Upload failed: ${(await res.text()).slice(0, 200)}`);
  return `${url}/storage/v1/object/public/${BUCKET}/${path}`;
}

/** Returns the uploaded URL, or the fallback (existing URL / text field) if no file was chosen. */
export async function maybeUpload(form: FormData, field: string, folder: string, fallback: string | null, opts?: Parameters<typeof uploadFile>[2]) {
  const f = form.get(field);
  if (f instanceof File && f.size) return uploadFile(f, folder, opts);
  return fallback;
}
