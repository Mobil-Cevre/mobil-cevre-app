// Yedekleme / geri yükleme. Tüm veriler tek bir .cevreyedek dosyasına yazılır.
// Biçim: "CEVRE-YEDEK 1\n" + "<içindekiler uzunluğu>\n" + içindekiler (JSON) + dosyaların ham baytları.
// Büyük PDF'ler base64'e çevrilmediği için telefon belleği zorlanmaz; geri yüklemede her dosya
// yedekten ayrı ayrı dilimlenerek okunur.
import { db } from './db.js';
import { esc } from './search.js';

const MAGIC = 'CEVRE-YEDEK 1\n';
const SECRET_KEYS = new Set(['aiKey']);
const enc = new TextEncoder();
const dec = new TextDecoder();

export async function makeBackup({ withFiles = true, withKey = false } = {}) {
  const docs = await db.allDocs();
  const meta = (await db.allMeta()).filter((m) => withKey || !SECRET_KEYS.has(m.key));
  const files = [];
  const parts = [];
  let offset = 0;
  if (withFiles) {
    for (const id of await db.allFileIds()) {
      const blob = await db.getFile(id);
      if (!blob) continue;
      files.push({ id, type: blob.type || '', name: blob.name || '', offset, size: blob.size });
      parts.push(blob);
      offset += blob.size;
    }
  }
  const manifest = {
    app: 'cevre-muhendisligi',
    version: 1,
    createdAt: Date.now(),
    counts: { docs: docs.length, files: files.length, meta: meta.length },
    withKey,
    docs,
    meta,
    files,
  };
  const mBytes = enc.encode(JSON.stringify(manifest));
  const blob = new Blob([MAGIC, `${mBytes.length}\n`, mBytes, ...parts], { type: 'application/octet-stream' });
  const d = new Date();
  const name = `cevre-yedek-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.cevreyedek`;
  return { blob, name, manifest };
}

export async function readBackup(file) {
  const head = dec.decode(await file.slice(0, 64).arrayBuffer());
  if (!head.startsWith(MAGIC)) throw new Error('Bu dosya bir Çevre Mühendisliği yedeği değil.');
  const nl = head.indexOf('\n', MAGIC.length);
  const len = Number(head.slice(MAGIC.length, nl));
  if (!(len > 0)) throw new Error('Yedek dosyası bozuk.');
  const start = enc.encode(head.slice(0, nl + 1)).length;
  const manifest = JSON.parse(dec.decode(await file.slice(start, start + len).arrayBuffer()));
  if (manifest.app !== 'cevre-muhendisligi') throw new Error('Yedek başka bir uygulamaya ait.');
  if (manifest.version > 1) throw new Error('Yedek, uygulamanın daha yeni bir sürümüyle alınmış. Önce uygulamayı güncelle.');
  return { manifest, dataStart: start + len };
}

// mode: 'merge' (aynı kimlikli kayıtların üzerine yazar, diğerlerini korur) | 'replace' (önce her şeyi siler)
export async function restoreBackup(file, { mode = 'merge', onProgress } = {}) {
  const { manifest, dataStart } = await readBackup(file);
  const total = manifest.files.length + manifest.docs.length;
  let n = 0;
  const tick = () => onProgress?.(++n, total);
  // Önce dosyanın tamamının okunabildiğini doğrula (kesik indirilmiş yedek mevcut veriyi silmesin).
  const last = manifest.files.at(-1);
  if (last && file.size < dataStart + last.offset + last.size) throw new Error('Yedek dosyası eksik (yarım inmiş olabilir). Hiçbir şey değiştirilmedi.');

  const keepKey = mode === 'replace' ? await db.getMeta('aiKey', '') : null;
  if (mode === 'replace') await db.clearAll();
  for (const f of manifest.files) {
    const part = file.slice(dataStart + f.offset, dataStart + f.offset + f.size, f.type);
    // Blob'u IndexedDB'ye kopyalanacak şekilde gerçek veriye çevir (yedek dosyasına bağlı kalmasın).
    const blob = new Blob([await part.arrayBuffer()], { type: f.type });
    await db.putFile(f.id, f.name ? new File([blob], f.name, { type: f.type }) : blob);
    tick();
  }
  for (const d of manifest.docs) {
    await db.putDoc(d);
    tick();
  }
  for (const m of manifest.meta) {
    let v = m.value;
    if (m.key === 'aiQueue' && Array.isArray(v)) v = v.map((x) => (x.status === 'gonderiliyor' ? { ...x, status: 'bekliyor' } : x));
    await db.setMeta(m.key, v);
  }
  // Yedekte anahtar yoksa telefondaki anahtar korunur.
  if (keepKey && !manifest.meta.some((m) => m.key === 'aiKey')) await db.setMeta('aiKey', keepKey);
  return manifest;
}

const fmtSize = (b) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');

export async function backupCard(el, toast) {
  const last = await db.getMeta('lastBackup', null);
  const days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  el.innerHTML = `<h3>🗄️ Yedekleme</h3>
    <p class="small">Belgeler, orijinal dosyalar, kayıtlı hesaplar, kendi tabloların, asistan geçmişi ve ayarlar tek dosyaya yazılır. Dosyayı Google Drive'a veya bilgisayarına kaydet. Telefon değişirse ya da veriler silinirse buradan geri yüklersin.</p>
    <p class="small">Son yedek: <b>${last ? new Date(last).toLocaleString('tr-TR') + (days >= 30 ? ' ⚠️ ' + days + ' gün önce' : '') : '⚠️ hiç alınmadı'}</b></p>
    <label class="small" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="bkFiles" checked> Orijinal dosyaları da ekle (PDF, görsel…)</label>
    <label class="small" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="bkKey"> Claude API anahtarını da ekle <span class="muted">(önerilmez)</span></label>
    <div class="row" style="margin-top:8px">
      <button class="btn primary" id="bkMake">💾 Yedek al</button>
      <button class="btn" id="bkRestore">📥 Yedekten geri yükle</button>
    </div>
    <p class="small muted" id="bkInfo" style="margin-bottom:0"></p>
    <input type="file" id="bkFile" accept=".cevreyedek,application/octet-stream" hidden>`;
  const info = el.querySelector('#bkInfo');

  el.querySelector('#bkMake').addEventListener('click', async () => {
    const withKey = el.querySelector('#bkKey').checked;
    if (withKey && !confirm('Anahtar yedek dosyasına açık metin olarak yazılır. Dosyayı kimseyle paylaşma. Devam edilsin mi?')) return;
    info.textContent = 'Yedek hazırlanıyor…';
    try {
      const { blob, name, manifest } = await makeBackup({ withFiles: el.querySelector('#bkFiles').checked, withKey });
      const file = new File([blob], name, { type: 'application/octet-stream' });
      let shared = false;
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Çevre Mühendisliği yedeği' });
          shared = true;
        } catch (e) {
          if (e.name === 'AbortError') {
            info.textContent = 'Paylaşım iptal edildi; yedek kaydedilmedi.';
            return;
          }
        }
      }
      if (!shared) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
      await db.setMeta('lastBackup', Date.now());
      toast('Yedek hazır: ' + fmtSize(blob.size));
      await backupCard(el, toast);
      el.querySelector('#bkInfo').textContent = `${name} · ${manifest.counts.docs} belge, ${manifest.counts.files} dosya, ${fmtSize(blob.size)}`;
    } catch (e) {
      info.textContent = '❌ Yedek alınamadı: ' + e.message;
    }
  });

  el.querySelector('#bkRestore').addEventListener('click', () => el.querySelector('#bkFile').click());
  el.querySelector('#bkFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let manifest;
    try {
      ({ manifest } = await readBackup(file));
    } catch (err) {
      return toast('❌ ' + err.message, 4000);
    }
    const dlg = document.createElement('dialog');
    dlg.className = 'dlg';
    dlg.innerHTML = `<h3 style="margin-top:0">Yedekten geri yükle</h3>
      <p class="small"><b>${esc(file.name)}</b> (${fmtSize(file.size)})<br>
      Tarih: ${new Date(manifest.createdAt).toLocaleString('tr-TR')}<br>
      ${manifest.counts.docs} belge, ${manifest.counts.files} dosya${manifest.withKey ? ', API anahtarı' : ''}</p>
      <label class="pick"><input type="radio" name="mode" value="merge" checked> <span><b>Birleştir</b><br><span class="small muted">Telefondaki veriler kalır; yedekteki kayıtlar eklenir, aynı olanların üzerine yazılır.</span></span></label>
      <label class="pick"><input type="radio" name="mode" value="replace"> <span><b>Tamamen değiştir</b><br><span class="small muted">Telefondaki tüm belge ve kayıtlar silinir, yerine yedek gelir. API anahtarın korunur.</span></span></label>
      <p class="small" id="rsProg"></p>
      <div class="row" style="justify-content:flex-end"><button class="btn" id="rsNo">Vazgeç</button><button class="btn primary" id="rsOk">Geri yükle</button></div>`;
    document.body.appendChild(dlg);
    dlg.showModal();
    dlg.addEventListener('close', () => dlg.remove());
    dlg.querySelector('#rsNo').onclick = () => dlg.close();
    dlg.querySelector('#rsOk').onclick = async () => {
      const mode = dlg.querySelector('[name=mode]:checked').value;
      if (mode === 'replace' && !confirm('Telefondaki tüm veriler silinip yedekle değiştirilecek. Emin misin?')) return;
      const prog = dlg.querySelector('#rsProg');
      dlg.querySelectorAll('button').forEach((b) => (b.disabled = true));
      try {
        await restoreBackup(file, { mode, onProgress: (i, t) => (prog.textContent = `Yükleniyor… ${i}/${t}`) });
        prog.textContent = '✅ Geri yüklendi, uygulama yeniden başlatılıyor…';
        setTimeout(() => location.reload(), 900);
      } catch (err) {
        prog.textContent = '❌ ' + err.message;
        dlg.querySelectorAll('button').forEach((b) => (b.disabled = false));
      }
    };
  });
}
