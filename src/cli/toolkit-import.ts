/**
 * Uploads the Reporting Toolkit PDFs and thumbnails through the admin API, so it works against any
 * server from any computer. Files are matched by name: `<toolkit id>.pdf` and `<toolkit id>.jpg`.
 *
 *   TOOLKIT_ADMIN_EMAIL=… TOOLKIT_ADMIN_PASSWORD=… \
 *     yarn toolkit:import --api=https://api.example.com            # shows what would change
 *     yarn toolkit:import --api=https://api.example.com --apply    # uploads and publishes
 *
 * --dir=toolkit-files   folder with the files
 * --force               also replace checklists that already have a PDF
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

interface Resource {
  id: string;
  title: string;
  category: string;
  pdf: string;
  pdfStatus: string;
  thumbnail?: string;
  status: string;
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const api = `${(option('api') ?? 'http://localhost:4000').replace(/\/(api\/?)?$/, '')}/api`;
  const dir = option('dir') ?? 'toolkit-files';
  const email = process.env.TOOLKIT_ADMIN_EMAIL;
  const password = process.env.TOOLKIT_ADMIN_PASSWORD;
  if (!email || !password)
    throw new Error('Set TOOLKIT_ADMIN_EMAIL and TOOLKIT_ADMIN_PASSWORD');
  if (!existsSync(dir)) throw new Error(`Folder not found: ${dir}`);

  let token = '';
  const send = async <T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> => {
    const form = body instanceof FormData;
    const res = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
      },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok)
      throw new Error(
        `${method} ${path} → ${res.status} ${text.slice(0, 300)}`,
      );
    return JSON.parse(text) as T;
  };
  const upload = async (purpose: string, file: string, type: string) => {
    const form = new FormData();
    form.append('purpose', purpose);
    form.append(
      'file',
      new Blob([readFileSync(join(dir, file))], { type }),
      file,
    );
    return (await send<{ url: string }>('POST', '/admin/uploads', form)).url;
  };

  token = (
    await send<{ accessToken: string }>('POST', '/auth/login', {
      email,
      password,
    })
  ).accessToken;
  try {
    const { resources } = await send<{ resources: Resource[] }>(
      'GET',
      '/admin/toolkit',
    );
    const files = new Set(readdirSync(dir));
    const ids = new Set(resources.map((r) => r.id));
    for (const f of files)
      if (f.endsWith('.pdf') && !ids.has(f.slice(0, -4)))
        console.log(`no matching checklist on the server: ${f}`);

    let changed = 0;
    for (const r of resources) {
      if (!files.has(`${r.id}.pdf`)) {
        console.log(`no file:  ${r.id}`);
        continue;
      }
      if (r.pdfStatus === 'ready' && !flag('force')) {
        console.log(`skipped:  ${r.id} (already has a PDF)`);
        continue;
      }
      changed++;
      if (!flag('apply')) {
        console.log(`to upload: ${r.id}`);
        continue;
      }
      const pdf = await upload('toolkit-pdf', `${r.id}.pdf`, 'application/pdf');
      const thumbnail = files.has(`${r.id}.jpg`)
        ? await upload('toolkit-thumbnail', `${r.id}.jpg`, 'image/jpeg')
        : (r.thumbnail ?? '');
      await send('PUT', `/admin/toolkit/${r.id}`, {
        title: r.title,
        category: r.category,
        status: r.status,
        pdf,
        pdfStatus: 'ready',
        thumbnail,
      });
      console.log(`uploaded: ${r.id}`);
      // The upload endpoint allows 60 files a minute.
      await new Promise((resolve) => setTimeout(resolve, 2_100));
    }
    console.log(
      flag('apply')
        ? `Done: ${changed} updated.`
        : `Nothing was changed. ${changed} would be uploaded; add --apply to do it.`,
    );
  } finally {
    await send('POST', '/auth/logout', {}).catch(() => undefined);
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
