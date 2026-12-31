// Meu Hub - Módulo Meus Documentos (Scanner, PDF, OCR e Preparação)

      const SCAN_SIZE = { a4: [1654, 2339], a5: [1165, 1654], card: [1348, 850] };
      const DOC_BASE_CATS = ['Pessoais', 'Holerites', 'Saúde', 'Casa', 'Contas', 'Banco', 'Outros'];
      const DOC_MODE_NAMES = { a4: 'Folha A4', a5: 'Folha A5', card: 'Cartão' };
      const TRASH_DAYS_MS = 30 * 864e5;

      let scanMode = 'a4';
      let scanDocsSession = { a4: [], a5: [], card: [] };
      let scanSesId = {};
      let scanSides = 2;
      let scanQueue = [];
      let scanSlot = null;
      let scanSrc = null;
      let scanPts = [];
      let scanFilter = 'magic';
      let scanStream = null;
      let scanCamId = 0;
      let scanBox = null;
      let scanFromCam = false;
      let scanBusy = false;
      let scanScale = 1;
      let scanDrag = -1;

      let docAll = [];
      let docActiveCat = 'Todos';
      let docViewerRec = null;
      let docSelectMode = false;
      let docSelectedIds = new Set();
      let activeManageDocId = null;
      let docViewerPageIdx = 0;
      let docViewerUrl = null;
      let docThumbUrls = [];
      function mkCanvas(w, h) {
        return Object.assign(document.createElement('canvas'), { width: w, height: h });
      }

      function docStamp() {
        return new Date().toLocaleString('sv').replace(/\D/g, '');
      }

      async function runDocWrite(operation) {
        try {
          await operation();
          return true;
        } catch (error) {
          // docsTx já marca a store como degradada e exibe o aviso de persistência.
          // O chamador deve interromper a confirmação visual da ação.
          return false;
        }
      }


      function docDateBR(s) {
        return `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}`;
      }

      function docNameOf(r) {
        return r.name || `${DOC_MODE_NAMES[r.mode] || 'Doc'} ${docDateBR(r.session)}`;
      }

      function docDaysTo(v) {
        const [a, m, d] = v.split('-').map(Number);
        const h = new Date();
        return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(h.getFullYear(), h.getMonth(), h.getDate())) / 864e5);
      }

      function docValText(v) {
        const d = docDaysTo(v);
        const br = v.split('-').reverse().join('/');
        return d < 0 ? `Vencido em ${br}` : d === 0 ? 'Vence hoje' : d <= 30 ? `Vence em ${d} dia(s) (${br})` : `Válido até ${br}`;
      }

      function openDocsHub() {
        showMainView('view-docs-hub');
        updateGreetings();
        loadAndRenderDocs();
      }

      async function loadAndRenderDocs() {
        try {
          const all = await docsTx('readonly', s => s.getAll());
          docAll = Array.isArray(all) ? all : memoryDocsFallback;
        } catch (e) {
          docAll = memoryDocsFallback;
        }
        docAll.sort((a, b) => (b.session || '').localeCompare(a.session || ''));
        renderDocsHub();
      }

      function renderDocsHub() {
        const cats = ['Todos', '★ Favoritos', '⚠ Vencidos', 'Vence em 7d', 'Vence em 15d', 'Vence em 30d', 'Sem validade', ...DOC_BASE_CATS, 'Lixeira'];
        if (!cats.includes(docActiveCat)) docActiveCat = 'Todos';
        document.getElementById('doc-category-chips').innerHTML = cats.map(c => `
          <button type="button" data-doc-cat="${esc(c)}" class="px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${c === docActiveCat ? 'bg-indigo-600 text-white accent-bg' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'}">${c}</button>
        `).join('');

        // Validity alerts (configurable threshold)
        const alertDays = Number((typeof state !== 'undefined' && state.docAlertDays) || 30);
        const alertSel = document.getElementById('doc-alert-days');
        if (alertSel) alertSel.value = String(alertDays);
        const isDocExpiredOrSoon = r => Boolean(r.expired) || (Boolean(r.val) && docDaysTo(r.val) <= alertDays);
        const expiring = docAll.filter(r => !r.del && isDocExpiredOrSoon(r)).sort((a, b) => (a.val || '0000').localeCompare(b.val || '0000'));
        const vencBanner = document.getElementById('doc-venc-banner');
        if (expiring.length > 0) {
          vencBanner.classList.remove('hidden');
          document.getElementById('doc-venc-list').innerHTML = expiring.map(r => `
            <button type="button" data-open-doc="${esc(r.id)}" class="block w-full text-left font-semibold text-rose-700 hover:underline">${esc(docNameOf(r))}: ${esc(r.expired ? 'Documento vencido' : docValText(r.val))}</button>
          `).join('');
        } else {
          vencBanner.classList.add('hidden');
        }

        const q = (document.getElementById('doc-search-input').value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const isTrash = docActiveCat === 'Lixeira';
        if (isTrash && docSelectMode) {
          docSelectMode = false;
          docSelectedIds.clear();
        }
        const filtered = docAll.filter(r => {
          if (Boolean(r.del) !== isTrash) return false;
          if (!isTrash && docActiveCat !== 'Todos') {
            if (docActiveCat === '★ Favoritos' && !r.fav) return false;
            else if (docActiveCat === '⚠ Vencidos' && !(r.expired || (r.val && docDaysTo(r.val) < 0))) return false;
            else if (docActiveCat === 'Vence em 7d' && !(r.val && docDaysTo(r.val) >= 0 && docDaysTo(r.val) <= 7)) return false;
            else if (docActiveCat === 'Vence em 15d' && !(r.val && docDaysTo(r.val) >= 0 && docDaysTo(r.val) <= 15)) return false;
            else if (docActiveCat === 'Vence em 30d' && !(r.val && docDaysTo(r.val) >= 0 && docDaysTo(r.val) <= 30)) return false;
            else if (docActiveCat === 'Sem validade' && (Boolean(r.val) || Boolean(r.expired))) return false;
            else if (!['★ Favoritos', '⚠ Vencidos', 'Vence em 7d', 'Vence em 15d', 'Vence em 30d', 'Sem validade'].includes(docActiveCat) && (r.cat || 'Outros') !== docActiveCat) return false;
          }
          const nm = docNameOf(r).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          const tx = (r.texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          return nm.includes(q) || tx.replace(/\s/g, '').includes(q.replace(/\s/g, ''));
        });
        filtered.sort((a, b) => isTrash ? (b.del - a.del) : ((b.fav ? 1 : 0) - (a.fav ? 1 : 0)));

        docThumbUrls.forEach(u => URL.revokeObjectURL(u));
        docThumbUrls = [];
        const selectBtn = document.getElementById('btn-doc-select-mode');
        const selectBar = document.getElementById('doc-selection-bar');
        if (selectBtn) {
          selectBtn.classList.toggle('hidden', isTrash);
          selectBtn.setAttribute('aria-pressed', String(docSelectMode));
          selectBtn.classList.toggle('bg-violet-600', docSelectMode);
          selectBtn.classList.toggle('text-white', docSelectMode);
          selectBtn.classList.toggle('border-violet-600', docSelectMode);
          selectBtn.classList.toggle('bg-white', !docSelectMode);
          selectBtn.classList.toggle('text-slate-700', !docSelectMode);
          selectBtn.classList.toggle('border-slate-200', !docSelectMode);
        }
        if (selectBar) {
          selectBar.classList.toggle('hidden', !docSelectMode || isTrash);
          const validIds = new Set(docAll.filter(x => !x.del).map(x => x.id));
          for (const id of [...docSelectedIds]) if (!validIds.has(id)) docSelectedIds.delete(id);
          const selCount = docSelectedIds.size;
          document.getElementById('doc-selection-count').textContent = `${selCount} selecionado(s)`;
          document.getElementById('btn-doc-zip-download').disabled = selCount === 0;
          document.getElementById('btn-doc-zip-share').disabled = selCount === 0;
          const allVisibleSelected = filtered.length > 0 && filtered.every(x => docSelectedIds.has(x.id));
          document.getElementById('btn-doc-select-all').textContent = allVisibleSelected ? 'Limpar' : 'Todos';
        }
        const grid = document.getElementById('doc-cards-grid');

        if (filtered.length === 0) {
          grid.innerHTML = `<div class="col-span-2 text-center py-10 px-4 bg-white rounded-2xl border border-slate-200 text-xs text-slate-500">${isTrash ? 'A lixeira está vazia.' : 'Nenhum documento aqui ainda. Toque no botão da câmera para digitalizar.'}</div>`;
          lucide.createIcons();
          return;
        }

        grid.innerHTML = filtered.map(r => {
          const firstBlob = (r.pages || []).find(Boolean);
          const thumbUrl = firstBlob ? URL.createObjectURL(firstBlob) : '';
          if (thumbUrl) docThumbUrls.push(thumbUrl);
          const valWarn = !isTrash && (r.expired || (r.val && docDaysTo(r.val) <= 30));
          const valWarnTxt = r.expired ? 'Documento vencido' : (r.val ? docValText(r.val) : '');
          const pageCount = (r.pages || []).filter(Boolean).length;

          const isSel = docSelectMode && docSelectedIds.has(r.id);
          return `<div class="bg-white rounded-2xl border p-2.5 flex flex-col gap-2 shadow-xs hover:shadow-md transition relative ${isSel ? 'border-violet-500 ring-2 ring-violet-500 bg-violet-50/30' : 'border-slate-200'}">
            <button type="button" data-open-doc="${esc(r.id)}" class="w-full text-left space-y-2">
              <div class="aspect-[4/3] w-full rounded-xl bg-slate-100 overflow-hidden border border-slate-200 flex items-center justify-center">
                ${thumbUrl ? `<img src="${thumbUrl}" alt="${esc(docNameOf(r))}" class="w-full h-full object-cover" />` : '<i data-lucide="file-text" class="w-6 h-6 text-slate-400"></i>'}
              </div>
              <div>
                <p class="font-bold text-slate-900 text-xs truncate">${esc(docNameOf(r))}</p>
                <p class="text-[10px] text-slate-500">${esc(r.cat || 'Outros')} · ${pageCount} pág.</p>
                ${valWarn ? `<p class="text-[10px] font-bold text-rose-600 mt-0.5">${esc(valWarnTxt)}</p>` : (r.indet ? '<p class="text-[10px] font-semibold text-emerald-600 mt-0.5">Validade indeterminada</p>' : '')}
              </div>
            </button>
            ${isTrash
              ? `<div class="grid grid-cols-2 gap-1 pt-1 border-t border-slate-100">
                  <button type="button" data-doc-restore="${esc(r.id)}" class="py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-bold">Restaurar</button>
                  <button type="button" data-doc-purge="${esc(r.id)}" class="py-1.5 rounded-lg bg-rose-50 text-rose-600 text-[10px] font-bold">Apagar</button>
                </div>`
              : (docSelectMode
                  ? `<span class="absolute top-3.5 right-3.5 w-6 h-6 rounded-full flex items-center justify-center shadow border ${isSel ? 'bg-violet-600 border-violet-600 text-white' : 'bg-white/95 border-slate-300 text-transparent'}" aria-hidden="true">
                      <i data-lucide="check" class="w-3.5 h-3.5"></i>
                    </span>`
                  : `<button type="button" data-doc-fav="${esc(r.id)}" class="absolute top-3.5 right-3.5 p-1.5 rounded-full bg-white/90 shadow ${r.fav ? 'text-amber-500' : 'text-slate-400'}" title="Favoritar">
                      <i data-lucide="star" class="w-3.5 h-3.5"></i>
                    </button>`)}
          </div>`;
        }).join('');
        lucide.createIcons();
      }

      // Camera & Capture
      function closeScanCamera() {
        scanCamId++;
        if (scanStream) { scanStream.getTracks().forEach(t => t.stop()); scanStream = null; }
        document.getElementById('modal-doc-camera').classList.add('hidden');
      }

      function layoutScanFrame() {
        const v = document.getElementById('scan-video');
        const W = v.videoWidth, H = v.videoHeight;
        if (!W || !H) return;
        const r = scanMode === 'card' ? 1.586 : 1 / 1.414;
        const w = Math.min(W * 0.86, H * 0.84 * r);
        const h = w / r;
        scanBox = { x: (W - w) / 2, y: (H - h) / 2, w, h };
        Object.assign(document.getElementById('scan-frame').style, {
          width: (w / W * 100) + '%',
          height: (h / H * 100) + '%'
        });
      }

      async function openScanCamera(slotIdx) {
        scanSlot = slotIdx;
        closeScanCamera();
        const id = scanCamId;
        const v = document.getElementById('scan-video');
        const isCard = scanMode === 'card';
        document.getElementById('scan-cam-title').textContent = isCard ? `Fotografando: ${['Frente', 'Verso'][slotIdx]}` : `Fotografando: Folha ${slotIdx + 1}`;
        document.getElementById('scan-cam-hint').textContent = isCard ? 'Encaixe o cartão deitado dentro da moldura.' : 'Encaixe a folha em pé dentro da moldura.';
        document.getElementById('btn-scan-cam-close').textContent = !isCard && slotIdx > 0 ? 'Concluir' : 'Cancelar';
        document.getElementById('btn-scan-shot').disabled = true;
        document.getElementById('modal-doc-camera').classList.remove('hidden');

        try {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('No camera API');
          const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } });
          if (id !== scanCamId) { s.getTracks().forEach(t => t.stop()); return; }
          scanStream = s;
          v.srcObject = s;
          await v.play();
          layoutScanFrame();
          document.getElementById('btn-scan-shot').disabled = false;
        } catch (e) {
          if (id !== scanCamId) return;
          closeScanCamera();
          showToast('Câmera indisponível aqui. Selecione uma foto da galeria.', 'info');
          document.getElementById('scan-file-cam-fallback').click();
        }
      }

      function takeScanShot() {
        const v = document.getElementById('scan-video');
        layoutScanFrame();
        if (!scanBox) return;
        const mx = Math.min(scanBox.x, scanBox.w * 0.08);
        const my = Math.min(scanBox.y, scanBox.h * 0.12);
        const c = mkCanvas(Math.round(scanBox.w + 2 * mx), Math.round(scanBox.h + 2 * my));
        c.getContext('2d').drawImage(v, scanBox.x - mx, scanBox.y - my, c.width, c.height, 0, 0, c.width, c.height);
        const i = scanSlot;
        closeScanCamera();
        scanSlot = i;
        scanFromCam = true;
        scanSrc = c;
        scanPts = [[mx, my], [mx + scanBox.w, my], [mx + scanBox.w, my + scanBox.h], [mx, my + scanBox.h]];
        openScanEditor();
      }

      // Edge Detection (Otsu) + Magnifier + Homography + Filters
      function scanInset() {
        const w = scanSrc.width, h = scanSrc.height, a = w * 0.06, b = h * 0.06;
        return [[a, b], [w - a, b], [w - a, h - b], [a, h - b]];
      }

      function detectScanEdges() {
        const k = 300 / Math.max(scanSrc.width, scanSrc.height);
        const w = Math.round(scanSrc.width * k), h = Math.round(scanSrc.height * k);
        const c = mkCanvas(w, h), x = c.getContext('2d');
        x.drawImage(scanSrc, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h), hs = Array(256).fill(0);
        let sum = 0;
        const bd = [[], [], []];
        for (let i = 0; i < g.length; i++) {
          const a = i % w, y = (i / w) | 0;
          if (a < 3 || y < 3 || a > w - 4 || y > h - 4) for (let j = 0; j < 3; j++) bd[j].push(d[i * 4 + j]);
        }
        const fundo = bd.map(v => v.sort((p, q) => p - q)[v.length >> 1]);
        for (let i = 0; i < g.length; i++) {
          g[i] = Math.min(255, Math.hypot(d[i * 4] - fundo[0], d[i * 4 + 1] - fundo[1], d[i * 4 + 2] - fundo[2]));
          hs[g[i]]++; sum += g[i];
        }
        let n = 0, s = 0, best = 0, t = 128;
        for (let v = 0; v < 256; v++) {
          n += hs[v]; s += v * hs[v]; const m = g.length - n;
          if (!n || !m) continue;
          const q = n * m * (s / n - (sum - s) / m) ** 2;
          if (q > best) { best = q; t = v; }
        }
        t = Math.min(t, 60);
        const seen = new Uint8Array(w * h); let big = [];
        for (let i = 0; i < g.length; i++) {
          if (seen[i] || g[i] <= t) continue;
          const st = [i], reg = []; seen[i] = 1;
          while (st.length) {
            const p = st.pop(); reg.push(p); const px = p % w;
            for (const q of [px ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p - w, p + w]) {
              if (q >= 0 && q < g.length && !seen[q] && g[q] > t) { seen[q] = 1; st.push(q); }
            }
          }
          if (reg.length > big.length) big = reg;
        }
        if (big.length < w * h * 0.12 || big.length > w * h * 0.96) return scanInset();
        const fs = [(a, b) => -a - b, (a, b) => a - b, (a, b) => a + b, (a, b) => b - a];
        return fs.map(f => {
          let m = -1e9, r;
          for (const p of big) { const a = p % w, b = (p / w) | 0, v = f(a, b); if (v > m) { m = v; r = [a / k, b / k]; } }
          return r;
        });
      }

      function drawScanCanvas() {
        const cv = document.getElementById('scan-cv');
        const maxW = Math.min(window.innerWidth - 32, 560), maxH = window.innerHeight * 0.54;
        scanScale = Math.min(maxW / scanSrc.width, maxH / scanSrc.height);
        cv.width = scanSrc.width * scanScale;
        cv.height = scanSrc.height * scanScale;
        const x = cv.getContext('2d');
        x.drawImage(scanSrc, 0, 0, cv.width, cv.height);
        x.strokeStyle = '#10b981'; x.lineWidth = 3; x.beginPath();
        scanPts.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0] * scanScale, p[1] * scanScale));
        x.closePath(); x.stroke();
        for (const p of scanPts) {
          x.beginPath(); x.arc(p[0] * scanScale, p[1] * scanScale, 11, 0, 7);
          x.fillStyle = 'rgba(16,185,129,0.55)'; x.fill(); x.stroke();
        }
        document.querySelectorAll('#scan-filters [data-sf]').forEach(b => {
          const act = b.dataset.sf === scanFilter;
          b.classList.toggle('bg-indigo-600', act);
          b.classList.toggle('bg-white/10', !act);
        });
        if (scanDrag >= 0) drawScanMagnifier(x, cv);
      }

      function drawScanMagnifier(x, cv) {
        const [px, py] = scanPts[scanDrag];
        const r = Math.min(72, cv.width * 0.22, cv.height * 0.3), z = scanScale * 3;
        const cx = px * scanScale > cv.width / 2 ? r + 6 : cv.width - r - 6, cy = r + 6;
        x.save(); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.clip();
        x.fillStyle = '#000'; x.fillRect(cx - r, cy - r, r * 2, r * 2);
        x.translate(cx, cy); x.scale(z, z); x.translate(-px, -py); x.drawImage(scanSrc, 0, 0);
        x.strokeStyle = '#10b981'; x.lineWidth = 2 / z; x.beginPath();
        for (const j of [(scanDrag + 3) % 4, (scanDrag + 1) % 4]) { x.moveTo(px, py); x.lineTo(...scanPts[j]); }
        x.stroke(); x.restore();
        x.strokeStyle = '#fff'; x.lineWidth = 4; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke();
        x.strokeStyle = '#f43f5e'; x.lineWidth = 1.5; x.beginPath();
        x.moveTo(cx - 14, cy); x.lineTo(cx + 14, cy); x.moveTo(cx, cy - 14); x.lineTo(cx, cy + 14); x.stroke();
      }

      function computeHomography(W, H, q) {
        const A = [];
        [[0, 0], [W, 0], [W, H], [0, H]].forEach(([u, v], i) => {
          const [x, y] = q[i];
          A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x], [0, 0, 0, u, v, 1, -u * y, -v * y, y]);
        });
        for (let c = 0; c < 8; c++) {
          let m = c;
          for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
          [A[c], A[m]] = [A[m], A[c]];
          for (let r = 0; r < 8; r++) if (r !== c) {
            const f = A[r][c] / A[c][c];
            for (let j = c; j < 9; j++) A[r][j] -= f * A[c][j];
          }
        }
        return A.map((r, i) => r[8] / r[i]);
      }

      function warpScanDocument() {
        const L = (a, b) => Math.hypot(scanPts[a][0] - scanPts[b][0], scanPts[a][1] - scanPts[b][1]);
        let [W, H] = SCAN_SIZE[scanMode];
        const wide = L(0, 1) + L(3, 2) > L(0, 3) + L(1, 2);
        if (wide !== W > H) [W, H] = [H, W];
        const h = computeHomography(W, H, scanPts), sw = scanSrc.width, sh = scanSrc.height;
        const s = scanSrc.getContext('2d').getImageData(0, 0, sw, sh).data;
        const c = mkCanvas(W, H), x = c.getContext('2d'), o = x.createImageData(W, H);
        for (let v = 0, i = 0; v < H; v++) for (let u = 0; u < W; u++, i += 4) {
          const z = h[6] * u + h[7] * v + 1;
          const X = Math.max(0, Math.min(sw - 1.001, (h[0] * u + h[1] * v + h[2]) / z));
          const Y = Math.max(0, Math.min(sh - 1.001, (h[3] * u + h[4] * v + h[5]) / z));
          const x0 = X | 0, y0 = Y | 0, a = X - x0, b = Y - y0, p = (y0 * sw + x0) * 4, q = p + sw * 4;
          for (let k = 0; k < 3; k++) o.data[i + k] = (s[p + k] * (1 - a) + s[p + 4 + k] * a) * (1 - b) + (s[q + k] * (1 - a) + s[q + 4 + k] * a) * b;
          o.data[i + 3] = 255;
        }
        if (scanFilter === 'beauty') beautifyScan(o);
        else if (scanFilter !== 'orig') enhanceScan(o);
        x.putImageData(o, 0, 0);
        return c;
      }

      function enhanceScan(o) {
        const { width: W, height: H, data: d } = o;
        const sm = mkCanvas(48, 64), sx = sm.getContext('2d'), tmp = mkCanvas(W, H);
        tmp.getContext('2d').putImageData(o, 0, 0);
        sx.drawImage(tmp, 0, 0, 48, 64);
        const a = sx.getImageData(0, 0, 48, 64), copy = a.data.slice();
        for (let y = 0; y < 64; y++) for (let x = 0; x < 48; x++) {
          let m = 0;
          for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
            const p = (Math.max(0, Math.min(63, y + j)) * 48 + Math.max(0, Math.min(47, x + i))) * 4;
            m = Math.max(m, (copy[p] * 3 + copy[p + 1] * 6 + copy[p + 2]) / 10);
          }
          const p = (y * 48 + x) * 4; a.data[p] = a.data[p + 1] = a.data[p + 2] = m;
        }
        sx.putImageData(a, 0, 0);
        const bg = mkCanvas(W, H), bx = bg.getContext('2d');
        bx.drawImage(sm, 0, 0, W, H);
        const l = bx.getImageData(0, 0, W, H).data;
        for (let i = 0; i < d.length; i += 4) {
          const gain = scanMode === 'card' ? 1 : 255 / Math.max(60, l[i]);
          for (let k = 0; k < 3; k++) d[i + k] = (d[i + k] * gain - 128) * 1.18 + 132;
          if (scanFilter !== 'magic') {
            let g = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
            if (scanFilter === 'bw') g = g > 165 ? 255 : 0;
            d[i] = d[i + 1] = d[i + 2] = g;
          }
        }
      }

      function beautifyScan(o) {
        const { width: W, height: H, data: d } = o, hs = Array(256).fill(0);
        const lum = i => (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
        for (let i = 0; i < d.length; i += 4) hs[lum(i) | 0]++;
        const pct = f => { let n = 0, v = 0; while (v < 255 && (n += hs[v]) < W * H * f) v++; return v; };
        const lo = Math.min(pct(0.01), 70), hi = Math.max(pct(0.97), 180);
        for (let i = 0; i < d.length; i += 4) {
          for (let k = 0; k < 3; k++) d[i + k] = (d[i + k] - lo) * 255 / (hi - lo);
          const g = lum(i);
          for (let k = 0; k < 3; k++) d[i + k] = g + (d[i + k] - g) * 1.12;
        }
      }

      function checkScanSharpness() {
        const xs = scanPts.map(p => p[0]), ys = scanPts.map(p => p[1]);
        const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys));
        const bw = Math.min(scanSrc.width, Math.max(...xs)) - x0, bh = Math.min(scanSrc.height, Math.max(...ys)) - y0;
        if (bw < 20 || bh < 20) { document.getElementById('scan-blur-alert').classList.add('hidden'); return; }
        const k = Math.min(1, 1200 / Math.max(bw, bh));
        const w = Math.max(3, Math.round(bw * k)), h = Math.max(3, Math.round(bh * k)), c = mkCanvas(w, h);
        c.getContext('2d').drawImage(scanSrc, x0, y0, bw, bh, 0, 0, w, h);
        const d = c.getContext('2d').getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
        for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
        const tons = Array.from(g).sort((a, b) => a - b);
        const contraste = tons[(tons.length * 0.995) | 0] - tons[(tons.length * 0.005) | 0];
        let blurry = false;
        if (contraste >= 40) {
          const mx = Math.round(w * 0.04) + 9, my = Math.round(h * 0.04) + 9;
          const dir = s => {
            const v = [];
            for (let y = my; y < h - my; y++) for (let a = mx; a < w - mx; a++) {
              const i = y * w + a, df = Math.abs(g[i + s] - g[i]);
              if (df < contraste * 0.04 || df < Math.abs(g[i] - g[i - s]) || df < Math.abs(g[i + 2 * s] - g[i + s])) continue;
              let lo = 255, hi = 0;
              for (let kk = -8; kk <= 8; kk++) { const q = g[i + kk * s]; if (q < lo) lo = q; if (q > hi) hi = q; }
              if (hi - lo > contraste * 0.2) v.push(df / (hi - lo));
            }
            if (v.length < 60) return null;
            v.sort((a, b) => a - b);
            return v[(v.length * 0.75) | 0];
          };
          const res = [dir(1), dir(w)].filter(n => n !== null);
          if (res.length && Math.min(...res) < 0.45) blurry = true;
        }
        document.getElementById('scan-blur-alert').classList.toggle('hidden', !blurry);
        document.getElementById('btn-scan-retake').classList.toggle('hidden', !scanFromCam);
      }

      function openScanEditor() {
        const curExisting = docAll.find(x => x.id === (activeManageDocId || `${scanMode}_${scanSesId[scanMode]}`));
        document.getElementById('scan-edit-name').value = curExisting && curExisting.name ? curExisting.name : '';
        document.getElementById('scan-edit-cat').value = curExisting && curExisting.cat ? curExisting.cat : 'Outros';
        document.getElementById('scan-edit-val').value = curExisting && curExisting.val ? curExisting.val : '';
        document.getElementById('scan-edit-expired').checked = Boolean(curExisting && curExisting.expired);
        document.getElementById('scan-edit-indet').checked = Boolean(curExisting && curExisting.indet);
        document.getElementById('scan-edit-val').disabled = Boolean(curExisting && curExisting.indet);
        document.getElementById('modal-doc-edit').classList.remove('hidden');
        document.getElementById('btn-scan-more').classList.toggle('hidden', !(scanMode !== 'card' && scanFromCam));
        document.getElementById('btn-scan-save').textContent = scanMode !== 'card' ? (scanQueue.length ? 'Salvar e continuar' : 'Concluir') : 'Salvar digitalização';
        drawScanCanvas();
        checkScanSharpness();
      }

      async function nextScanInQueue() {
        const f = scanQueue.shift();
        if (!f) {
          scanSlot = null;
          document.getElementById('modal-doc-edit').classList.add('hidden');
          loadAndRenderDocs();
          return;
        }
        const img = new Image(), u = URL.createObjectURL(f);
        img.src = u;
        try { await img.decode(); } catch (e) { URL.revokeObjectURL(u); showToast('Use uma imagem JPG ou PNG.', 'error'); return nextScanInQueue(); }
        const k = Math.min(1, 2800 / Math.max(img.width, img.height));
        scanSrc = mkCanvas(Math.round(img.width * k), Math.round(img.height * k));
        scanSrc.getContext('2d').drawImage(img, 0, 0, scanSrc.width, scanSrc.height);
        URL.revokeObjectURL(u);
        scanFromCam = false;
        scanPts = detectScanEdges();
        openScanEditor();
      }

      async function persistScanSession() {
        const m = scanMode, L = scanDocsSession[m];
        scanSesId[m] = scanSesId[m] || docStamp();
        const session = scanSesId[m], id = activeManageDocId || `${m}_${session}`;
        const pages = Array.from(L, p => p ? p.blob : null);
        const old = docAll.find(x => x.id === id);
        if (pages.some(Boolean)) {
          const edName = document.getElementById('scan-edit-name') ? document.getElementById('scan-edit-name').value.trim() : '';
          const edCat = document.getElementById('scan-edit-cat') ? document.getElementById('scan-edit-cat').value : 'Outros';
          const edVal = document.getElementById('scan-edit-val') ? document.getElementById('scan-edit-val').value : '';
          const edExp = document.getElementById('scan-edit-expired') ? document.getElementById('scan-edit-expired').checked : false;
          const edIndet = document.getElementById('scan-edit-indet') ? document.getElementById('scan-edit-indet').checked : false;
          const rec = {
            ...old,
            id,
            mode: m,
            session,
            pages,
            name: edName || (old && old.name ? old.name : ''),
            cat: edCat || (old && old.cat ? old.cat : 'Outros'),
            val: edIndet ? '' : (edVal || (old && old.val ? old.val : '')),
            indet: edIndet,
            expired: edIndet ? false : (edExp || (old && old.expired ? old.expired : false)),
            texto: old ? (old.texto || '') : ''
          };
          memoryDocsFallback = [...memoryDocsFallback.filter(x => x.id !== id), rec];
          await docsTx('readwrite', s => s.put(rec));
        } else if (old) {
          const rec = { ...old, del: Date.now() };
          memoryDocsFallback = [...memoryDocsFallback.filter(x => x.id !== id), rec];
          await docsTx('readwrite', s => s.put(rec));
          delete scanSesId[m];
        }
      }

      async function commitScan(more) {
        if (scanBusy) return;
        scanBusy = true;
        document.getElementById('btn-scan-save').textContent = 'Processando...';
        await new Promise(r => setTimeout(r, 40));
        try {
          const warped = warpScanDocument();
          const blob = await new Promise(r => warped.toBlob(r, 'image/jpeg', 0.92));
          const item = { blob, url: URL.createObjectURL(blob) };
          const L = scanDocsSession[scanMode];
          if (scanMode === 'card') {
            const idx = scanSlot !== null ? scanSlot : (scanSides === 2 && L[0] ? 1 : 0);
            if (L[idx]) URL.revokeObjectURL(L[idx].url);
            L[idx] = item;
            scanSlot = null;
          } else {
            L.push(item);
          }
          await persistScanSession();
          const again = scanFromCam && (scanMode === 'card' ? (scanSides === 2 && L[0] && !L[1]) : more === true);
          scanFromCam = false;
          await nextScanInQueue();
          if (again) openScanCamera(scanMode === 'card' ? 1 : L.length);
          else showToast('Documento digitalizado!', 'success');
        } catch (e) {
          const storageFailure = e && /gravação permanente|IndexedDB|armazenamento/i.test(String(e.message || e));
          showToast(
            storageFailure
              ? 'O documento não foi confirmado no armazenamento permanente. Ele foi mantido apenas nesta sessão quando possível; não feche o app antes de recuperar seus dados.'
              : 'Não foi possível processar a digitalização. Ajuste os cantos e tente novamente.',
            'error'
          );
        }
        scanBusy = false;
      }

      // Native PDF Generator (for Document Viewer & Card A4 Sheet)
      async function makeNativePdf(pgs) {
        const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
        const add = v => { const b = typeof v === 'string' ? enc.encode(v) : v; parts.push(b); len += b.length; };
        const obj = (n, ...v) => { offs[n] = len; add(n + ' 0 obj\n'); v.forEach(add); add('\nendobj\n'); };
        add('%PDF-1.4\n');
        obj(1, '<</Type/Catalog/Pages 2 0 R>>');
        obj(2, `<</Type/Pages/Kids[${pgs.map((p, i) => (3 + i * 3) + ' 0 R').join(' ')}]/Count ${pgs.length}>>`);
        for (let i = 0; i < pgs.length; i++) {
          const p = pgs[i], n = 3 + i * 3, jpg = new Uint8Array(await p.blob.arrayBuffer());
          const kFit = Math.min(p.pw / p.w, p.ph / p.h);
          const dw = (p.w * kFit).toFixed(2), dh = (p.h * kFit).toFixed(2);
          const dx = ((p.pw - dw) / 2).toFixed(2), dy = ((p.ph - dh) / 2).toFixed(2);
          const draw = `q ${dw} 0 0 ${dh} ${dx} ${dy} cm /I Do Q`;
          obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${p.pw} ${p.ph}]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`);
          obj(n + 1, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`, jpg, '\nendstream');
          obj(n + 2, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`);
        }
        const start = len, total = offs.length;
        add(`xref\n0 ${total}\n0000000000 65535 f \n` + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
        return new Blob(parts, { type: 'application/pdf' });
      }

      async function buildCardA4Sheet(blobs) {
        const px = mm => mm * 300 / 25.4, c = mkCanvas(2480, 3508), x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        const im = await Promise.all(blobs.map(b => createImageBitmap(b)));
        const sizes = im.map(i => i.width >= i.height ? [px(85.6), px(54)] : [px(54), px(85.6)]);
        const gap = px(18);
        let y = (c.height - sizes.reduce((a, s) => a + s[1], 0) - gap * (im.length - 1)) / 2;
        im.forEach((img, n) => {
          const [w, h] = sizes[n], left = (c.width - w) / 2, r = px(3.18);
          const k = Math.min(w / img.width, h / img.height);
          const dw = img.width * k, dh = img.height * k;
          const ox = left + (w - dw) / 2, oy = y + (h - dh) / 2;
          x.save(); x.beginPath(); x.moveTo(left + r, y); x.arcTo(left + w, y, left + w, y + h, r);
          x.arcTo(left + w, y + h, left, y + h, r); x.arcTo(left, y + h, left, y, r); x.arcTo(left, y, left + w, y, r);
          x.closePath(); x.clip();
          x.fillStyle = '#fff'; x.fillRect(left, y, w, h);
          x.drawImage(img, ox, oy, dw, dh);
          x.restore();
          x.strokeStyle = '#bbb'; x.lineWidth = 2; x.stroke();
          // Marcas de corte externas (estilo cartão digitalizado em folha A4)
          x.strokeStyle = '#666'; x.lineWidth = 2; x.beginPath();
          const a = px(1.5), b = px(6);
          for (const [cx, dx] of [[left, -1], [left + w, 1]]) {
            for (const [cy, dy] of [[y, -1], [y + h, 1]]) {
              x.moveTo(cx + dx * a, cy); x.lineTo(cx + dx * b, cy);
              x.moveTo(cx, cy + dy * a); x.lineTo(cx, cy + dy * b);
            }
          }
          x.stroke();
          y += h + gap;
        });
        return c;
      }

      let pendingPdfAction = 'download';
      let lastSharedPdf = null;

      async function buildDocPdfBlob(rec, forceCardSheet = false) {
        const blobs = (rec.pages || []).filter(Boolean);
        if (!blobs.length) return null;
        let pdfBlob;
        if (rec.mode === 'card' || forceCardSheet) {
          const c = await buildCardA4Sheet(blobs.slice(0, 2));
          const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
          pdfBlob = await makeNativePdf([{ blob: b, w: c.width, h: c.height, pw: 595.28, ph: 841.89 }]);
        } else {
          const pgs = [];
          for (const blob of blobs) {
            const img = await createImageBitmap(blob);
            let [pw, ph] = rec.mode === 'a5' ? [419.53, 595.28] : [595.28, 841.89];
            if (img.width > img.height) [pw, ph] = [ph, pw];
            pgs.push({ blob, w: img.width, h: img.height, pw, ph });
            img.close();
          }
          pdfBlob = await makeNativePdf(pgs);
        }
        const fileName = `${docNameOf(rec).replace(/[^a-zA-Z0-9_-]+/g, '_')}_${docStamp().slice(-6)}.pdf`;
        return { pdfBlob, fileName };
      }

      function triggerPdfDownload(pdfBlob, fileName) {
        const url = URL.createObjectURL(pdfBlob);
        const a = document.createElement('a');
        a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }

      async function exportDocPdf(rec, forceCardSheet = false) {
        const built = await buildDocPdfBlob(rec, forceCardSheet);
        if (!built) return;
        triggerPdfDownload(built.pdfBlob, built.fileName);
        showToast('PDF baixado!', 'success');
      }

      async function shareDocPdf(rec, forceCardSheet = false) {
        const built = await buildDocPdfBlob(rec, forceCardSheet);
        if (!built) return;
        lastSharedPdf = built;
        const pdfFile = new File([built.pdfBlob], built.fileName, { type: 'application/pdf' });
        if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [pdfFile] }))) {
          try {
            await navigator.share({
              title: docNameOf(rec),
              text: `Documento PDF: ${docNameOf(rec)}`,
              files: [pdfFile]
            });
            showToast('Documento compartilhado!', 'success');
            return;
          } catch (err) {
            if (err && err.name === 'AbortError') return;
          }
        }
        // Fallback para navegadores sem Web Share de arquivos: baixa o PDF e abre opções diretas
        triggerPdfDownload(built.pdfBlob, built.fileName);
        const msg = encodeURIComponent(`Segue o documento em PDF: ${docNameOf(rec)} (${built.fileName})`);
        document.getElementById('doc-share-modal-title').textContent = 'Compartilhar PDF';
        document.getElementById('link-share-whatsapp').href = `https://wa.me/?text=${msg}`;
        document.getElementById('link-share-line').href = `https://line.me/R/msg/text/?${msg}`;
        document.getElementById('link-share-email').href = `mailto:?subject=${encodeURIComponent(docNameOf(rec))}&body=${msg}`;
        document.getElementById('doc-share-fallback-info').textContent = `O arquivo "${built.fileName}" foi baixado. Anexe-o no aplicativo desejado:`;
        document.getElementById('modal-doc-share-options').classList.remove('hidden');
        lucide.createIcons();
      }

      // Pure-JS PKZIP Generator (STORE + CRC32 + UTF-8) for offline multi-document export
      const ZIP_CRC_TABLE = (() => {
        const t = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
          let c = i;
          for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
          t[i] = c >>> 0;
        }
        return t;
      })();

      function zipCrc32(bytes) {
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) c = ZIP_CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
      }

      function makeZipBlob(entries) {
        const enc = new TextEncoder();
        const now = new Date();
        const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
        const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
        const localParts = [];
        const cdParts = [];
        let offset = 0;
        let cdSize = 0;

        for (const entry of entries) {
          const nameBytes = enc.encode(entry.name);
          const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
          const crc = zipCrc32(data);

          const lh = new ArrayBuffer(30 + nameBytes.length);
          const lv = new DataView(lh);
          lv.setUint32(0, 0x04034b50, true);
          lv.setUint16(4, 20, true);
          lv.setUint16(6, 0x0800, true); // UTF-8 filename
          lv.setUint16(8, 0, true);      // STORE
          lv.setUint16(10, dosTime, true);
          lv.setUint16(12, dosDate, true);
          lv.setUint32(14, crc, true);
          lv.setUint32(18, data.length, true);
          lv.setUint32(22, data.length, true);
          lv.setUint16(26, nameBytes.length, true);
          lv.setUint16(28, 0, true);
          new Uint8Array(lh, 30).set(nameBytes);

          localParts.push(new Uint8Array(lh), data);

          const cd = new ArrayBuffer(46 + nameBytes.length);
          const cv = new DataView(cd);
          cv.setUint32(0, 0x02014b50, true);
          cv.setUint16(4, 20, true);
          cv.setUint16(6, 20, true);
          cv.setUint16(8, 0x0800, true);
          cv.setUint16(10, 0, true);
          cv.setUint16(12, dosTime, true);
          cv.setUint16(14, dosDate, true);
          cv.setUint32(16, crc, true);
          cv.setUint32(20, data.length, true);
          cv.setUint32(24, data.length, true);
          cv.setUint16(28, nameBytes.length, true);
          cv.setUint16(30, 0, true);
          cv.setUint16(32, 0, true);
          cv.setUint16(34, 0, true);
          cv.setUint16(36, 0, true);
          cv.setUint32(38, 0, true);
          cv.setUint32(42, offset, true);
          new Uint8Array(cd, 46).set(nameBytes);

          const cdBytes = new Uint8Array(cd);
          cdParts.push(cdBytes);
          cdSize += cdBytes.length;
          offset += 30 + nameBytes.length + data.length;
        }

        const eocd = new ArrayBuffer(22);
        const ev = new DataView(eocd);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(4, 0, true);
        ev.setUint16(6, 0, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, cdSize, true);
        ev.setUint32(16, offset, true);
        ev.setUint16(20, 0, true);

        return new Blob([...localParts, ...cdParts, new Uint8Array(eocd)], { type: 'application/zip' });
      }

      async function buildDocsZipBlob(recs, frontOnly = false) {
        const entries = [];
        const usedNames = new Set();
        for (const rec of recs) {
          const validPages = (rec.pages || []).filter(Boolean);
          if (!validPages.length) continue;
          const targetRec = frontOnly ? { ...rec, pages: [validPages[0]] } : rec;
          const built = await buildDocPdfBlob(targetRec, targetRec.mode === 'card');
          if (!built) continue;
          let uniqueName = built.fileName;
          if (usedNames.has(uniqueName)) {
            const dotIdx = uniqueName.lastIndexOf('.');
            const base = dotIdx > 0 ? uniqueName.slice(0, dotIdx) : uniqueName;
            const ext = dotIdx > 0 ? uniqueName.slice(dotIdx) : '.pdf';
            let counter = 2;
            while (usedNames.has(`${base}_${counter}${ext}`)) counter++;
            uniqueName = `${base}_${counter}${ext}`;
          }
          usedNames.add(uniqueName);
          entries.push({ name: uniqueName, data: new Uint8Array(await built.pdfBlob.arrayBuffer()) });
        }
        if (!entries.length) return null;
        const zipBlob = makeZipBlob(entries);
        const stamp = docStamp();
        const zipName = `documentos_meu_hub_${stamp.slice(0, 8)}_${stamp.slice(8, 12)}.zip`;
        return { zipBlob, zipName, count: entries.length };
      }

      async function exportDocsZip(recs, frontOnly = false) {
        showToast('Gerando arquivo ZIP...', 'info');
        const built = await buildDocsZipBlob(recs, frontOnly);
        if (!built) { showToast('Nenhum documento válido selecionado.', 'error'); return; }
        triggerPdfDownload(built.zipBlob, built.zipName);
        docSelectMode = false;
        docSelectedIds.clear();
        renderDocsHub();
        showToast(`ZIP com ${built.count} documento(s) baixado!`, 'success');
      }

      async function shareDocsZip(recs, frontOnly = false) {
        showToast('Preparando pacote ZIP...', 'info');
        const built = await buildDocsZipBlob(recs, frontOnly);
        if (!built) { showToast('Nenhum documento válido selecionado.', 'error'); return; }
        lastSharedPdf = { pdfBlob: built.zipBlob, fileName: built.zipName };
        const zipFile = new File([built.zipBlob], built.zipName, { type: 'application/zip' });
        if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [zipFile] }))) {
          try {
            await navigator.share({
              title: `Documentos (${built.count})`,
              text: `Pacote ZIP com ${built.count} documento(s) em PDF do Meu Hub.`,
              files: [zipFile]
            });
            docSelectMode = false;
            docSelectedIds.clear();
            renderDocsHub();
            showToast('Pacote ZIP compartilhado!', 'success');
            return;
          } catch (err) {
            if (err && err.name === 'AbortError') return;
          }
        }
        triggerPdfDownload(built.zipBlob, built.zipName);
        const msg = encodeURIComponent(`Segue o pacote ZIP com ${built.count} documento(s) em PDF: ${built.zipName}`);
        document.getElementById('doc-share-modal-title').textContent = 'Compartilhar ZIP';
        document.getElementById('link-share-whatsapp').href = `https://wa.me/?text=${msg}`;
        document.getElementById('link-share-line').href = `https://line.me/R/msg/text/?${msg}`;
        document.getElementById('link-share-email').href = `mailto:?subject=${encodeURIComponent(`Documentos (${built.count}) - Meu Hub`)}&body=${msg}`;
        document.getElementById('doc-share-fallback-info').textContent = `O pacote "${built.zipName}" (${built.count} PDFs) foi baixado. Anexe-o no aplicativo desejado:`;
        document.getElementById('modal-doc-share-options').classList.remove('hidden');
        docSelectMode = false;
        docSelectedIds.clear();
        renderDocsHub();
        lucide.createIcons();
      }

      // Viewer & Manage Pages
      function openDocViewer(rec) {
        docViewerRec = rec;
        docViewerPageIdx = 0;
        document.getElementById('doc-viewer-title').textContent = docNameOf(rec);
        document.getElementById('btn-doc-viewer-fav').classList.toggle('text-amber-400', Boolean(rec.fav));
        document.getElementById('modal-doc-viewer').classList.remove('hidden');
        renderDocViewerPage();
      }

      function renderDocViewerPage() {
        const pages = (docViewerRec.pages || []).filter(Boolean);
        if (docViewerUrl) URL.revokeObjectURL(docViewerUrl);
        if (!pages.length) return;
        docViewerUrl = URL.createObjectURL(pages[docViewerPageIdx]);
        document.getElementById('doc-viewer-img').src = docViewerUrl;
        document.getElementById('doc-viewer-nav').classList.toggle('hidden', pages.length < 2);
        document.getElementById('doc-viewer-page-num').textContent = `${docViewerPageIdx + 1} de ${pages.length}`;
        document.getElementById('btn-doc-v-prev').disabled = docViewerPageIdx === 0;
        document.getElementById('btn-doc-v-next').disabled = docViewerPageIdx === pages.length - 1;
        lucide.createIcons();
      }

      function renderDocManageModal() {
        const isCard = scanMode === 'card';
        const L = scanDocsSession[scanMode];
        document.getElementById('doc-card-sides-row').classList.toggle('hidden', !isCard);
        document.getElementById('doc-card-extra-actions').classList.toggle('hidden', !(isCard && scanSides === 2 && L[0] && L[1]));
        const n = isCard ? scanSides : L.length;
        const grid = document.getElementById('doc-manage-pages-grid');
        grid.innerHTML = '';
        for (let i = 0; i < n; i++) {
          const item = L[i];
          const label = isCard ? ['Frente', 'Verso'][i] : `Folha ${i + 1}`;
          const card = document.createElement('div');
          card.className = 'bg-slate-50 border border-slate-200 rounded-2xl p-2.5 flex flex-col gap-2';
          card.innerHTML = `<p class="font-bold text-xs text-slate-800">${label}</p>` +
            (item
              ? `<img src="${item.url}" class="w-full h-36 object-contain rounded-xl bg-white" /><button type="button" data-del-scan-page="${i}" class="py-1.5 rounded-lg bg-rose-50 text-rose-600 text-xs font-semibold">Remover</button>`
              : `<button type="button" data-scan-slot="${i}" class="py-8 rounded-xl border border-dashed border-slate-300 text-indigo-600 text-xs font-semibold">+ Escanear</button>`);
          grid.appendChild(card);
        }
      }

      // Wire up Document & Scanner listeners
      document.getElementById('btn-nav-docs').addEventListener('click', openDocsHub);
      document.getElementById('btn-fin-nav-docs').addEventListener('click', openDocsHub);
      document.getElementById('btn-docs-nav-ponto').addEventListener('click', () => {
        showMainView('view-home');
        renderHome();
      });
      document.getElementById('btn-docs-nav-financas').addEventListener('click', openFinanceHub);
      document.getElementById('btn-docs-nav-docs').addEventListener('click', openDocsHub);
      document.getElementById('drawer-go-docs').addEventListener('click', () => { closeDrawer(); openDocsHub(); });

      document.getElementById('btn-scan-menu-top').addEventListener('click', () => document.getElementById('modal-doc-mode').classList.remove('hidden'));
      document.getElementById('btn-doc-fab-scan').addEventListener('click', () => document.getElementById('modal-doc-mode').classList.remove('hidden'));
      document.getElementById('btn-doc-quick-gallery').addEventListener('click', () => {
        activeManageDocId = null; scanMode = 'a4'; scanFilter = 'magic'; scanDocsSession.a4 = []; delete scanSesId.a4; scanSlot = null;
        document.getElementById('scan-file-gallery').click();
      });
      document.getElementById('doc-search-input').addEventListener('input', renderDocsHub);
      const docAlertDaysEl = document.getElementById('doc-alert-days');
      if (docAlertDaysEl) {
        docAlertDaysEl.addEventListener('change', (e) => {
          const previousDays = state.docAlertDays;
          state.docAlertDays = Number(e.target.value) || 30;
          if (!saveState()) {
            state.docAlertDays = previousDays;
            e.target.value = String(previousDays || 30);
            return;
          }
          renderDocsHub();
        });
      }

      document.querySelectorAll('[data-start-scan]').forEach(b => {
        b.addEventListener('click', () => {
          closeModal('modal-doc-mode');
          activeManageDocId = null; scanMode = b.dataset.startScan;
          scanFilter = scanMode === 'card' ? 'beauty' : 'magic';
          scanDocsSession[scanMode] = []; delete scanSesId[scanMode];
          openScanCamera(0);
        });
      });

      document.querySelectorAll('[data-start-gallery]').forEach(b => {
        b.addEventListener('click', () => {
          closeModal('modal-doc-mode');
          activeManageDocId = null; scanMode = b.dataset.startGallery;
          scanFilter = scanMode === 'card' ? 'beauty' : 'magic';
          scanDocsSession[scanMode] = []; delete scanSesId[scanMode];
          scanSlot = null;
          document.getElementById('scan-file-gallery').click();
        });
      });

      ['scan-file-gallery', 'scan-file-cam-fallback'].forEach(fid => {
        document.getElementById(fid).addEventListener('change', (e) => {
          scanQueue = [...e.target.files];
          if (scanMode === 'card') scanQueue = scanQueue.slice(0, scanSlot !== null ? 1 : scanSides);
          e.target.value = '';
          if (scanQueue.length) nextScanInQueue();
        });
      });

      document.getElementById('btn-scan-cam-close').addEventListener('click', () => { closeScanCamera(); loadAndRenderDocs(); });
      document.getElementById('btn-scan-shot').addEventListener('click', takeScanShot);
      document.getElementById('btn-scan-retake').addEventListener('click', () => {
        document.getElementById('modal-doc-edit').classList.add('hidden');
        openScanCamera(scanMode === 'card' ? scanSlot : scanDocsSession[scanMode].length);
      });
      document.getElementById('btn-scan-rot').addEventListener('click', () => {
        const c = mkCanvas(scanSrc.height, scanSrc.width), x = c.getContext('2d'), h = scanSrc.height;
        x.translate(h, 0); x.rotate(Math.PI / 2); x.drawImage(scanSrc, 0, 0);
        const p = scanPts.map(([a, b]) => [h - b, a]);
        scanPts = [p[3], p[0], p[1], p[2]]; scanSrc = c; drawScanCanvas();
      });
      document.getElementById('btn-scan-auto').addEventListener('click', () => { scanPts = detectScanEdges(); drawScanCanvas(); });
      document.getElementById('btn-scan-full').addEventListener('click', () => { scanPts = [[0, 0], [scanSrc.width, 0], [scanSrc.width, scanSrc.height], [0, scanSrc.height]]; drawScanCanvas(); });
      document.querySelectorAll('#scan-filters [data-sf]').forEach(b => {
        b.addEventListener('click', () => { scanFilter = b.dataset.sf; drawScanCanvas(); });
      });
      document.getElementById('btn-scan-cancel').addEventListener('click', nextScanInQueue);
      document.getElementById('btn-scan-save').addEventListener('click', () => commitScan(false));
      document.getElementById('btn-scan-more').addEventListener('click', () => commitScan(true));

      const scanCv = document.getElementById('scan-cv');
      const getScanPos = e => { const r = scanCv.getBoundingClientRect(); return [(e.clientX - r.left) * scanCv.width / r.width / scanScale, (e.clientY - r.top) * scanCv.height / r.height / scanScale]; };
      scanCv.addEventListener('pointerdown', e => {
        const p = getScanPos(e), ds = scanPts.map(q => Math.hypot(q[0] - p[0], q[1] - p[1])), m = Math.min(...ds);
        if (m < 45 / scanScale) { scanDrag = ds.indexOf(m); scanCv.setPointerCapture(e.pointerId); drawScanCanvas(); }
      });
      scanCv.addEventListener('pointermove', e => {
        if (scanDrag < 0) return;
        const p = getScanPos(e);
        scanPts[scanDrag] = [Math.max(0, Math.min(scanSrc.width, p[0])), Math.max(0, Math.min(scanSrc.height, p[1]))];
        drawScanCanvas();
      });
      scanCv.addEventListener('pointerup', () => { if (scanDrag >= 0) { scanDrag = -1; drawScanCanvas(); } });
      scanCv.addEventListener('pointercancel', () => { if (scanDrag >= 0) { scanDrag = -1; drawScanCanvas(); } });

      // Viewer & Metadata listeners
      document.getElementById('btn-doc-viewer-close').addEventListener('click', () => { document.getElementById('modal-doc-viewer').classList.add('hidden'); loadAndRenderDocs(); });
      document.getElementById('btn-doc-v-prev').addEventListener('click', () => { if (docViewerPageIdx > 0) { docViewerPageIdx--; renderDocViewerPage(); } });
      document.getElementById('btn-doc-v-next').addEventListener('click', () => { docViewerPageIdx++; renderDocViewerPage(); });
      document.getElementById('btn-doc-viewer-fav').addEventListener('click', async () => {
        if (!docViewerRec) return;
        docViewerRec.fav = !docViewerRec.fav;
        if (!await runDocWrite(() => docsTx('readwrite', s => s.put(docViewerRec)))) return;
        document.getElementById('btn-doc-viewer-fav').classList.toggle('text-amber-400', Boolean(docViewerRec.fav));
      });
      function getSelectedDocRecords() {
        return docAll.filter(r => !r.del && docSelectedIds.has(r.id));
      }

      function openPdfPageChoiceModal(actionMode) {
        pendingPdfAction = actionMode;
        if (actionMode === 'zip-download' || actionMode === 'zip-share') {
          document.getElementById('card-pdf-choice-title').textContent = actionMode === 'zip-share' ? 'Compartilhar pacote ZIP' : 'Gerar pacote ZIP';
          document.getElementById('card-pdf-choice-desc').textContent = 'Alguns documentos selecionados possuem frente e verso ou mais de uma página. Como deseja gerar os PDFs dentro do ZIP?';
          document.getElementById('btn-card-pdf-both').textContent = 'Frente e Verso / Todas as páginas';
          document.getElementById('btn-card-pdf-front').textContent = 'Só Frente (1ª página de cada)';
          document.getElementById('modal-card-pdf-choice').classList.remove('hidden');
          return;
        }
        const isCard = docViewerRec.mode === 'card';
        const modeLabel = docViewerRec.mode === 'a5' ? 'A5' : (isCard ? 'Cartão em folha A4' : 'A4');
        document.getElementById('card-pdf-choice-title').textContent = actionMode === 'share' ? `Compartilhar PDF (${modeLabel})` : `Gerar PDF (${modeLabel})`;
        document.getElementById('card-pdf-choice-desc').textContent = isCard
          ? 'Escolha se deseja incluir frente e verso ou apenas a frente na folha A4:'
          : 'Este documento possui mais de uma página. Como deseja gerar o arquivo?';
        document.getElementById('btn-card-pdf-both').textContent = isCard ? 'Frente e Verso (1 folha A4)' : `Todas as páginas (${(docViewerRec.pages || []).filter(Boolean).length} págs.)`;
        document.getElementById('btn-card-pdf-front').textContent = isCard ? 'Só Frente (1 folha A4)' : 'Apenas a 1ª página (Frente)';
        document.getElementById('modal-card-pdf-choice').classList.remove('hidden');
      }

      document.getElementById('btn-doc-select-mode').addEventListener('click', () => {
        if (docActiveCat === 'Lixeira') docActiveCat = 'Todos';
        docSelectMode = !docSelectMode;
        if (!docSelectMode) docSelectedIds.clear();
        renderDocsHub();
      });
      document.getElementById('btn-doc-select-cancel').addEventListener('click', () => {
        docSelectMode = false;
        docSelectedIds.clear();
        renderDocsHub();
      });
      document.getElementById('btn-doc-select-all').addEventListener('click', () => {
        const q = (document.getElementById('doc-search-input').value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const visible = docAll.filter(r => {
          if (r.del) return false;
          if (docActiveCat !== 'Todos') {
            if (docActiveCat === '★ Favoritos' && !r.fav) return false;
            else if (docActiveCat === '⚠ Vencidos' && !(r.expired || (r.val && docDaysTo(r.val) < 0))) return false;
            else if (docActiveCat !== '★ Favoritos' && docActiveCat !== '⚠ Vencidos' && (r.cat || 'Outros') !== docActiveCat) return false;
          }
          const nm = docNameOf(r).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          const tx = (r.texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          return nm.includes(q) || tx.replace(/\s/g, '').includes(q.replace(/\s/g, ''));
        });
        const allSelected = visible.length > 0 && visible.every(r => docSelectedIds.has(r.id));
        if (allSelected) visible.forEach(r => docSelectedIds.delete(r.id));
        else visible.forEach(r => docSelectedIds.add(r.id));
        renderDocsHub();
      });
      document.getElementById('btn-doc-zip-download').addEventListener('click', () => {
        const recs = getSelectedDocRecords();
        if (!recs.length) return;
        if (recs.some(r => (r.pages || []).filter(Boolean).length >= 2)) {
          openPdfPageChoiceModal('zip-download');
          return;
        }
        exportDocsZip(recs, false);
      });
      document.getElementById('btn-doc-zip-share').addEventListener('click', () => {
        const recs = getSelectedDocRecords();
        if (!recs.length) return;
        if (recs.some(r => (r.pages || []).filter(Boolean).length >= 2)) {
          openPdfPageChoiceModal('zip-share');
          return;
        }
        shareDocsZip(recs, false);
      });

      document.getElementById('btn-doc-v-pdf').addEventListener('click', () => {
        if (!docViewerRec) return;
        const pages = (docViewerRec.pages || []).filter(Boolean);
        if (pages.length >= 2) {
          openPdfPageChoiceModal('download');
          return;
        }
        exportDocPdf(docViewerRec);
      });
      document.getElementById('btn-doc-v-share').addEventListener('click', () => {
        if (!docViewerRec) return;
        const pages = (docViewerRec.pages || []).filter(Boolean);
        if (pages.length >= 2) {
          openPdfPageChoiceModal('share');
          return;
        }
        shareDocPdf(docViewerRec);
      });
      document.getElementById('btn-card-pdf-both').addEventListener('click', () => {
        closeModal('modal-card-pdf-choice');
        if (pendingPdfAction === 'zip-download' || pendingPdfAction === 'zip-share') {
          const recs = getSelectedDocRecords();
          if (pendingPdfAction === 'zip-share') shareDocsZip(recs, false);
          else exportDocsZip(recs, false);
          return;
        }
        if (!docViewerRec) return;
        const isCard = docViewerRec.mode === 'card';
        if (pendingPdfAction === 'share') shareDocPdf(docViewerRec, isCard);
        else exportDocPdf(docViewerRec, isCard);
      });
      document.getElementById('btn-card-pdf-front').addEventListener('click', () => {
        closeModal('modal-card-pdf-choice');
        if (pendingPdfAction === 'zip-download' || pendingPdfAction === 'zip-share') {
          const recs = getSelectedDocRecords();
          if (pendingPdfAction === 'zip-share') shareDocsZip(recs, true);
          else exportDocsZip(recs, true);
          return;
        }
        if (!docViewerRec) return;
        const pages = (docViewerRec.pages || []).filter(Boolean);
        if (!pages.length) return;
        const frontRec = { ...docViewerRec, pages: [pages[0]] };
        const isCard = docViewerRec.mode === 'card';
        if (pendingPdfAction === 'share') shareDocPdf(frontRec, isCard);
        else exportDocPdf(frontRec, isCard);
      });
      document.getElementById('btn-share-download-again').addEventListener('click', () => {
        if (lastSharedPdf) triggerPdfDownload(lastSharedPdf.pdfBlob, lastSharedPdf.fileName);
      });
      document.getElementById('btn-doc-v-edit').addEventListener('click', () => {
        if (!docViewerRec) return;
        document.getElementById('doc-meta-id').value = docViewerRec.id;
        document.getElementById('doc-meta-name').value = docNameOf(docViewerRec);
        document.getElementById('doc-meta-cat').value = docViewerRec.cat || 'Outros';
        document.getElementById('doc-meta-val').value = docViewerRec.val || '';
        document.getElementById('doc-meta-expired').checked = Boolean(docViewerRec.expired);
        document.getElementById('doc-meta-indet').checked = Boolean(docViewerRec.indet);
        document.getElementById('doc-meta-val').disabled = Boolean(docViewerRec.indet);
        document.getElementById('modal-doc-meta').classList.remove('hidden');
      });
      document.getElementById('scan-edit-indet').addEventListener('change', (e) => {
        document.getElementById('scan-edit-val').disabled = e.target.checked;
        if (e.target.checked) { document.getElementById('scan-edit-val').value = ''; document.getElementById('scan-edit-expired').checked = false; }
      });
      document.getElementById('scan-edit-expired').addEventListener('change', (e) => {
        if (e.target.checked) { document.getElementById('scan-edit-indet').checked = false; document.getElementById('scan-edit-val').disabled = false; }
      });
      document.getElementById('doc-meta-indet').addEventListener('change', (e) => {
        document.getElementById('doc-meta-val').disabled = e.target.checked;
        if (e.target.checked) { document.getElementById('doc-meta-val').value = ''; document.getElementById('doc-meta-expired').checked = false; }
      });
      document.getElementById('doc-meta-expired').addEventListener('change', (e) => {
        if (e.target.checked) { document.getElementById('doc-meta-indet').checked = false; document.getElementById('doc-meta-val').disabled = false; }
      });

      document.getElementById('form-doc-meta').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('doc-meta-id').value;
        const r = docAll.find(x => x.id === id) || docViewerRec;
        if (!r) return;
        r.name = document.getElementById('doc-meta-name').value.trim();
        r.cat = document.getElementById('doc-meta-cat').value;
        r.val = document.getElementById('doc-meta-val').value;
        r.indet = document.getElementById('doc-meta-indet').checked;
        r.expired = r.indet ? false : document.getElementById('doc-meta-expired').checked;
        if (r.indet) r.val = '';
        if (!await runDocWrite(() => docsTx('readwrite', s => s.put(r)))) return;
        if (docViewerRec && docViewerRec.id === r.id) document.getElementById('doc-viewer-title').textContent = docNameOf(r);
        closeModal('modal-doc-meta');
        loadAndRenderDocs();
        showToast('Detalhes salvos!', 'success');
      });

      document.getElementById('btn-doc-v-pages').addEventListener('click', () => {
        if (!docViewerRec) return;
        activeManageDocId = docViewerRec.id;
        scanMode = docViewerRec.mode || 'a4';
        scanSesId[scanMode] = docViewerRec.session;
        scanDocsSession[scanMode] = (docViewerRec.pages || []).map(b => b ? { blob: b, url: URL.createObjectURL(b) } : undefined);
        if (scanMode === 'card') scanSides = docViewerRec.pages[1] ? 2 : 1;
        document.getElementById('modal-doc-viewer').classList.add('hidden');
        renderDocManageModal();
        document.getElementById('modal-doc-manage').classList.remove('hidden');
      });
      document.getElementById('btn-doc-manage-done').addEventListener('click', () => { closeModal('modal-doc-manage'); loadAndRenderDocs(); });
      document.getElementById('btn-manage-add-cam').addEventListener('click', () => { closeModal('modal-doc-manage'); openScanCamera(scanDocsSession[scanMode].length); });
      document.getElementById('btn-manage-add-gal').addEventListener('click', () => { closeModal('modal-doc-manage'); scanSlot = null; document.getElementById('scan-file-gallery').click(); });
      document.getElementById('btn-card-pdf-a4').addEventListener('click', () => {
        const blobs = scanDocsSession.card.filter(Boolean).map(p => p.blob);
        exportDocPdf({ mode: 'card', session: scanSesId.card || docStamp(), pages: blobs });
      });
      document.getElementById('btn-card-join-img').addEventListener('click', async () => {
        const im = await Promise.all(scanDocsSession.card.filter(Boolean).map(async p => { const i = new Image(); i.src = p.url; await i.decode(); return i; }));
        if (im.length < 2) return;
        const W = Math.max(...im.map(i => i.width)), m = 60, c = mkCanvas(W + m * 2, im[0].height + im[1].height + m * 3), x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        let y = m; for (const i of im) { x.drawImage(i, m + (W - i.width) / 2, y); y += i.height + m; }
        const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
        const url = URL.createObjectURL(b), a = document.createElement('a');
        a.href = url; a.download = 'cartao_frente_verso.jpg'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      });

      document.getElementById('btn-doc-v-del').addEventListener('click', () => {
        if (!docViewerRec) return;
        openConfirm('Mover para lixeira', 'Você terá 30 dias para restaurar este documento.', async () => {
          docViewerRec.del = Date.now();
          if (!await runDocWrite(() => docsTx('readwrite', s => s.put(docViewerRec)))) return;
          document.getElementById('modal-doc-viewer').classList.add('hidden');
          loadAndRenderDocs();
          showToast('Movido para a lixeira.');
        });
      });

      // Link Document -> Ponto Company Payslips
      document.getElementById('btn-doc-v-link-ponto').addEventListener('click', () => {
        if (!docViewerRec || state.companies.length === 0) { showToast('Cadastre uma empresa no Ponto primeiro.', 'error'); return; }
        document.getElementById('doc-link-company-sel').innerHTML = state.companies.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
        document.getElementById('modal-doc-link-ponto').classList.remove('hidden');
      });
      document.getElementById('form-doc-link-ponto').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!docViewerRec) return;
        const compId = document.getElementById('doc-link-company-sel').value;
        const firstBlob = (docViewerRec.pages || []).find(Boolean);
        if (!firstBlob) return;
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const saveResult = await savePayslipRecord({
              id: `ps_${Date.now()}`,
              companyId: compId,
              name: `${docNameOf(docViewerRec)}.jpg`,
              type: 'image/jpeg',
              size: firstBlob.size,
              dataUrl: reader.result,
              createdAt: new Date().toISOString()
            });
            if (!saveResult || saveResult.ok !== true || saveResult.temporary) {
              showToast('O anexo ficou apenas temporariamente disponível e não foi confirmado no armazenamento permanente. Tente novamente antes de sair do app.', 'error');
              return;
            }
            closeModal('modal-doc-link-ponto');
            showToast('Holerite vinculado à empresa no Ponto!', 'success');
          } catch (err) {
            showToast('Não foi possível salvar permanentemente o holerite no Ponto.', 'error');
          }
        };
        reader.readAsDataURL(firstBlob);
      });

      // Delegated clicks for Document Grid & Manage Modal
      document.addEventListener('click', async (e) => {
        const catBtn = e.target.closest('[data-doc-cat]');
        if (catBtn) { docActiveCat = catBtn.dataset.docCat; renderDocsHub(); return; }
        const openBtn = e.target.closest('[data-open-doc]');
        if (openBtn) {
          const id = openBtn.dataset.openDoc;
          if (docSelectMode) {
            if (docSelectedIds.has(id)) docSelectedIds.delete(id);
            else docSelectedIds.add(id);
            renderDocsHub();
            return;
          }
          const rec = docAll.find(x => x.id === id);
          if (rec) openDocViewer(rec);
          return;
        }
        const favBtn = e.target.closest('[data-doc-fav]');
        if (favBtn) {
          const rec = docAll.find(x => x.id === favBtn.dataset.docFav);
          if (rec) { rec.fav = !rec.fav; if (!await runDocWrite(() => docsTx('readwrite', s => s.put(rec)))) return; renderDocsHub(); }
          return;
        }
        const restBtn = e.target.closest('[data-doc-restore]');
        if (restBtn) {
          const rec = docAll.find(x => x.id === restBtn.dataset.docRestore);
          if (rec) { delete rec.del; if (!await runDocWrite(() => docsTx('readwrite', s => s.put(rec)))) return; loadAndRenderDocs(); showToast('Documento restaurado!', 'success'); }
          return;
        }
        const purgeBtn = e.target.closest('[data-doc-purge]');
        if (purgeBtn) {
          const id = purgeBtn.dataset.docPurge;
          openConfirm('Apagar permanentemente', 'Não será possível recuperar após apagar. Continuar?', async () => {
            if (!await runDocWrite(() => docsTx('readwrite', s => s.delete(id)))) return;
            memoryDocsFallback = memoryDocsFallback.filter(x => x.id !== id);
            loadAndRenderDocs();
            showToast('Documento apagado.');
          });
          return;
        }
        const slotBtn = e.target.closest('[data-scan-slot]');
        if (slotBtn) { closeModal('modal-doc-manage'); openScanCamera(Number(slotBtn.dataset.scanSlot)); return; }
        const delPgBtn = e.target.closest('[data-del-scan-page]');
        if (delPgBtn) {
          const idx = Number(delPgBtn.dataset.delScanPage);
          const L = scanDocsSession[scanMode];
          const removed = L[idx];
          const fallbackBefore = memoryDocsFallback.slice();
          if (scanMode === 'card') L[idx] = undefined; else L.splice(idx, 1);
          try {
            await persistScanSession();
          } catch (error) {
            // A remoção não foi confirmada: restaura a sessão e o fallback anterior.
            if (scanMode === 'card') L[idx] = removed;
            else L.splice(idx, 0, removed);
            memoryDocsFallback = fallbackBefore;
            showToast('Não foi possível salvar a remoção da página. Ela foi mantida na sessão; tente novamente antes de sair do app.', 'error');
            return;
          }
          if (removed && removed.url) URL.revokeObjectURL(removed.url);
          renderDocManageModal();
        }
      });

      // Clean expired trash (> 30 days) on startup
      (async () => {
        try {
          const all = await docsTx('readonly', s => s.getAll());
          if (Array.isArray(all)) {
            const expired = all.filter(r => r.del && Date.now() - r.del >= TRASH_DAYS_MS);
            for (const r of expired) {
              try {
                await docsTx('readwrite', s => s.delete(r.id));
              } catch (error) {
                // A falha já marca o armazenamento como degradado; interrompe a limpeza
                // para não repetir operações em uma store que acabou de falhar.
                console.warn('[Meu Hub] Limpeza automática da lixeira interrompida; os registros restantes serão reavaliados na próxima abertura.', error);
                break;
              }
            }
          }
        } catch (e) {}
      })();

      // ==================== ETAPA 2: PREPARAR ENVIO, ASSINATURA, OCR & PIN ====================
      let prepState = null, prepSel = null, prepMove = null;

      async function openDocPrep(rec) {
        const pages = [];
        for (const b of (rec.pages || [])) {
          if (b) pages.push({ img: await createImageBitmap(b), items: [] });
        }
        if (!pages.length) return;
        prepState = { rec, pages, n: 0 };
        prepSel = null;
        document.getElementById('prep-wm').value = '';
        document.getElementById('modal-doc-viewer').classList.add('hidden');
        document.getElementById('modal-doc-prep').classList.remove('hidden');
        paintPrepCanvas();
      }

      function closeDocPrep() {
        if (prepState) prepState.pages.forEach(p => p.img.close());
        prepState = null;
        document.getElementById('modal-doc-prep').classList.add('hidden');
        loadAndRenderDocs();
      }

      function composePrep(c, pg, showSel) {
        const { img, items } = pg, W = img.width, H = img.height;
        c.width = W; c.height = H;
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0);
        for (const it of items) {
          if (it.img) x.drawImage(it.img, it.x, it.y, it.w, it.h);
          else { x.fillStyle = '#000'; x.fillRect(it.x, it.y, it.w, it.h); }
        }
        const t = document.getElementById('prep-wm').value.trim();
        if (t) {
          x.save();
          const f = Math.round(Math.min(W, H) / 18);
          x.font = `bold ${f}px sans-serif`;
          x.fillStyle = 'rgba(190,20,60,0.3)';
          x.translate(W / 2, H / 2); x.rotate(-Math.PI / 6);
          const d = Math.hypot(W, H) / 2, passo = x.measureText(t).width + f * 3;
          for (let y = -d, l = 0; y < d; y += f * 4, l++) {
            for (let a = -d - (l % 2) * passo / 2; a < d; a += passo) x.fillText(t, a, y);
          }
          x.restore();
        }
        if (showSel && prepSel) {
          x.strokeStyle = '#f43f5e'; x.lineWidth = Math.max(3, W / 200);
          x.strokeRect(prepSel.x, prepSel.y, prepSel.w, prepSel.h);
        }
      }

      function paintPrepCanvas() {
        if (!prepState) return;
        const pg = prepState.pages[prepState.n], c = document.getElementById('prep-cv');
        composePrep(c, pg, true);
        document.getElementById('prep-page-num').textContent = `Página ${prepState.n + 1} de ${prepState.pages.length}`;
        document.getElementById('btn-prep-prev').disabled = prepState.n === 0;
        document.getElementById('btn-prep-next').disabled = prepState.n === prepState.pages.length - 1;
        document.getElementById('prep-sel-box').classList.toggle('hidden', !prepSel);
        if (prepSel) {
          document.getElementById('prep-sel-h-wrap').classList.toggle('hidden', Boolean(prepSel.img));
          document.getElementById('prep-sel-w').value = (prepSel.w / c.width) * 100;
          document.getElementById('prep-sel-h').value = (prepSel.h / c.height) * 100;
        }
      }

      function addPrepItem(img, fw) {
        if (!prepState) return;
        const pg = prepState.pages[prepState.n], W = pg.img.width, H = pg.img.height;
        const w = W * fw, h = img ? w * img.height / img.width : H * 0.04;
        prepSel = { img, w, h, x: (W - w) / 2, y: (H - h) / 2 };
        pg.items.push(prepSel);
        paintPrepCanvas();
      }

      const prepCv = document.getElementById('prep-cv');
      const prepAt = e => { const r = prepCv.getBoundingClientRect(); return [(e.clientX - r.left) * prepCv.width / r.width, (e.clientY - r.top) * prepCv.height / r.height]; };
      prepCv.addEventListener('pointerdown', e => {
        if (!prepState) return;
        const [a, b] = prepAt(e), m = prepCv.width * 0.025;
        prepSel = [...prepState.pages[prepState.n].items].reverse().find(i => a >= i.x - m && a <= i.x + i.w + m && b >= i.y - m && b <= i.y + i.h + m) || null;
        prepMove = prepSel ? [a - prepSel.x, b - prepSel.y] : null;
        if (prepSel) prepCv.setPointerCapture(e.pointerId);
        paintPrepCanvas();
      });
      prepCv.addEventListener('pointermove', e => {
        if (!prepMove || !prepState) return;
        const [a, b] = prepAt(e);
        prepSel.x = a - prepMove[0]; prepSel.y = b - prepMove[1];
        composePrep(prepCv, prepState.pages[prepState.n], true);
      });
      prepCv.addEventListener('pointerup', () => { prepMove = null; });
      prepCv.addEventListener('pointercancel', () => { prepMove = null; });

      document.getElementById('prep-sel-w').addEventListener('input', e => {
        if (!prepSel) return;
        const w = prepCv.width * e.target.value / 100;
        if (prepSel.img) prepSel.h *= w / prepSel.w;
        prepSel.w = w;
        composePrep(prepCv, prepState.pages[prepState.n], true);
      });
      document.getElementById('prep-sel-h').addEventListener('input', e => {
        if (!prepSel) return;
        prepSel.h = prepCv.height * e.target.value / 100;
        composePrep(prepCv, prepState.pages[prepState.n], true);
      });
      document.getElementById('btn-prep-sel-del').addEventListener('click', () => {
        if (!prepState || !prepSel) return;
        const arr = prepState.pages[prepState.n].items;
        arr.splice(arr.indexOf(prepSel), 1); prepSel = null; paintPrepCanvas();
      });
      document.getElementById('btn-prep-prev').addEventListener('click', () => { if (prepState.n > 0) { prepState.n--; prepSel = null; paintPrepCanvas(); } });
      document.getElementById('btn-prep-next').addEventListener('click', () => { if (prepState.n < prepState.pages.length - 1) { prepState.n++; prepSel = null; paintPrepCanvas(); } });
      document.getElementById('prep-wm').addEventListener('input', paintPrepCanvas);
      document.getElementById('btn-prep-bar').addEventListener('click', () => addPrepItem(null, 0.4));
      document.getElementById('btn-prep-date').addEventListener('click', () => {
        const t = new Date().toLocaleDateString('pt-BR'), c = mkCanvas(360, 70), x = c.getContext('2d');
        x.font = '52px sans-serif'; x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 180, 35);
        addPrepItem(c, 0.25);
      });
      document.getElementById('btn-prep-cancel').addEventListener('click', closeDocPrep);
      document.getElementById('btn-prep-save').addEventListener('click', async () => {
        if (!prepState) return;
        if (!document.getElementById('prep-wm').value.trim() && !prepState.pages.some(p => p.items.length)) {
          showToast('Adicione um item ou marca d\'água antes de salvar.', 'error'); return;
        }
        const out = [];
        for (const pg of prepState.pages) {
          const c = mkCanvas(1, 1); composePrep(c, pg, false);
          out.push(await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92)));
        }
        const ses = docStamp();
        const newDoc = {
          id: `${prepState.rec.mode}_${ses}_copy`,
          mode: prepState.rec.mode,
          session: ses,
          pages: out,
          name: `${docNameOf(prepState.rec)} (para envio)`,
          cat: prepState.rec.cat || 'Outros',
          texto: prepState.rec.texto || ''
        };
        memoryDocsFallback.push(newDoc);
        if (!await runDocWrite(() => docsTx('readwrite', s => s.put(newDoc)))) return;
        closeDocPrep();
        showToast('Cópia para envio salva!', 'success');
      });

      // Signature Pad + AES-GCM Encrypted Storage
      const sigCv = document.getElementById('sig-cv'), sigCtx = sigCv.getContext('2d');
      let sigInk = null, sigHasInk = false;
      function clearSig() { sigCtx.clearRect(0, 0, sigCv.width, sigCv.height); sigHasInk = false; }
      const sigPos = e => { const r = sigCv.getBoundingClientRect(); return [(e.clientX - r.left) * sigCv.width / r.width, (e.clientY - r.top) * sigCv.height / r.height]; };
      sigCv.addEventListener('pointerdown', e => { sigInk = sigPos(e); sigCv.setPointerCapture(e.pointerId); });
      sigCv.addEventListener('pointermove', e => {
        if (!sigInk) return;
        const p = sigPos(e);
        sigCtx.strokeStyle = '#10206b'; sigCtx.lineWidth = 5; sigCtx.lineCap = 'round';
        sigCtx.beginPath(); sigCtx.moveTo(...sigInk); sigCtx.lineTo(...p); sigCtx.stroke();
        sigInk = p; sigHasInk = true;
      });
      sigCv.addEventListener('pointerup', () => { sigInk = null; });
      sigCv.addEventListener('pointercancel', () => { sigInk = null; });

      function cropSig() {
        const d = sigCtx.getImageData(0, 0, sigCv.width, sigCv.height).data;
        let a = sigCv.width, b = sigCv.height, c = -1, e = -1;
        for (let y = 0; y < sigCv.height; y++) for (let x = 0; x < sigCv.width; x++) {
          if (d[(y * sigCv.width + x) * 4 + 3] > 30) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); e = Math.max(e, y); }
        }
        if (!sigHasInk || c < 0) return null;
        const o = mkCanvas(c - a + 1, e - b + 1);
        o.getContext('2d').drawImage(sigCv, -a, -b);
        return o;
      }

      document.getElementById('btn-prep-sig').addEventListener('click', () => {
        clearSig();
        let hasSaved = false;
        try { hasSaved = Boolean(localStorage.getItem('meu_hub_testes_sig_v1')); } catch (e) {}
        document.getElementById('sig-msg').textContent = hasSaved ? 'Há uma assinatura guardada. Digite a senha para abrir.' : '';
        document.getElementById('sig-pass').value = '';
        document.getElementById('modal-doc-sig').classList.remove('hidden');
      });
      document.getElementById('btn-sig-close').addEventListener('click', () => document.getElementById('modal-doc-sig').classList.add('hidden'));
      document.getElementById('btn-sig-clear').addEventListener('click', clearSig);
      document.getElementById('btn-sig-photo').addEventListener('click', () => document.getElementById('sig-file-input').click());
      document.getElementById('sig-file-input').addEventListener('change', async e => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        try {
          const i = await createImageBitmap(f), k = Math.min(sigCv.width / i.width, sigCv.height / i.height);
          clearSig();
          sigCtx.drawImage(i, (sigCv.width - i.width * k) / 2, (sigCv.height - i.height * k) / 2, i.width * k, i.height * k);
          i.close();
          const o = sigCtx.getImageData(0, 0, sigCv.width, sigCv.height), d = o.data;
          const L = j => (d[j] * 3 + d[j + 1] * 6 + d[j + 2]) / 10, v = [];
          for (let j = 0; j < d.length; j += 4) if (d[j + 3]) v.push(L(j));
          v.sort((a, b) => a - b); const papel = v[(v.length * 0.7) | 0];
          for (let j = 0; j < d.length; j += 4) d[j + 3] = Math.min(d[j + 3], Math.max(0, (papel - 25 - L(j)) * 6));
          sigCtx.putImageData(o, 0, 0); sigHasInk = true;
        } catch (err) { document.getElementById('sig-msg').textContent = 'Não consegui abrir a foto.'; }
      });
      document.getElementById('btn-sig-use').addEventListener('click', () => {
        const c = cropSig();
        if (!c) { document.getElementById('sig-msg').textContent = 'Desenhe ou importe uma assinatura.'; return; }
        document.getElementById('modal-doc-sig').classList.add('hidden');
        addPrepItem(c, 0.3);
      });
      document.getElementById('btn-sig-keep').addEventListener('click', async () => {
        const c = cropSig(), s = document.getElementById('sig-pass').value;
        if (!c) { document.getElementById('sig-msg').textContent = 'Desenhe ou importe uma assinatura.'; return; }
        if (s.length < 8) { document.getElementById('sig-msg').textContent = 'A senha precisa de 8 caracteres ou mais.'; return; }
        try {
          const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
          const dados = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveAesKey(s, salt), te.encode(c.toDataURL())));
          localStorage.setItem('meu_hub_testes_sig_v1', JSON.stringify([[...salt], [...iv], [...dados]]));
          document.getElementById('modal-doc-sig').classList.add('hidden');
          addPrepItem(c, 0.3);
          showToast('Assinatura guardada com senha!', 'success');
        } catch (e) { document.getElementById('sig-msg').textContent = 'Erro ao guardar assinatura.'; }
      });
      document.getElementById('btn-sig-load').addEventListener('click', async () => {
        let g = null; try { g = localStorage.getItem('meu_hub_testes_sig_v1'); } catch (e) {}
        if (!g) { document.getElementById('sig-msg').textContent = 'Não há assinatura guardada.'; return; }
        try {
          const [salt, iv, dados] = JSON.parse(g).map(a => new Uint8Array(a));
          const url = td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await deriveAesKey(document.getElementById('sig-pass').value, salt), dados));
          const i = new Image(); i.src = url; await i.decode();
          document.getElementById('modal-doc-sig').classList.add('hidden');
          addPrepItem(i, 0.3);
        } catch (e) { document.getElementById('sig-msg').textContent = 'Senha incorreta.'; }
      });
      document.getElementById('btn-sig-erase').addEventListener('click', () => {
        openConfirm('Apagar assinatura', 'Deseja apagar a assinatura guardada?', () => {
          try { localStorage.removeItem('meu_hub_testes_sig_v1'); } catch (e) {}
          document.getElementById('sig-msg').textContent = 'Assinatura apagada.';
        });
      });

      // OCR (Tesseract.js on demand)
      const OCR_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      let ocrTargetRec = null, ocrJobId = 0, ocrWorker = null;

      function loadTesseract() {
        if (window.Tesseract) return Promise.resolve();
        return new Promise((res, rej) => {
          const s = document.createElement('script');
          s.src = OCR_CDN; s.crossOrigin = 'anonymous'; s.onload = res; s.onerror = () => { s.remove(); rej(new Error('net')); };
          document.head.appendChild(s);
        });
      }

      function stopOcr() {
        ocrJobId++;
        if (ocrWorker) { ocrWorker.terminate(); ocrWorker = null; }
        document.getElementById('btn-ocr-read').disabled = false;
      }

      document.getElementById('btn-doc-v-ocr').addEventListener('click', () => {
        if (!docViewerRec) return;
        stopOcr();
        ocrTargetRec = docViewerRec;
        document.getElementById('ocr-title').textContent = `Texto: ${docNameOf(docViewerRec)}`;
        document.getElementById('ocr-text').value = docViewerRec.texto || '';
        document.getElementById('ocr-status').textContent = docViewerRec.texto ? 'Texto salvo anteriormente.' : 'Escolha o idioma e toque em Ler texto.';
        document.getElementById('modal-doc-ocr').classList.remove('hidden');
      });
      document.getElementById('btn-ocr-close').addEventListener('click', () => { stopOcr(); document.getElementById('modal-doc-ocr').classList.add('hidden'); });
      document.getElementById('btn-ocr-read').addEventListener('click', async () => {
        if (!ocrTargetRec) return;
        const job = ++ocrJobId, pages = (ocrTargetRec.pages || []).filter(Boolean);
        if (!pages.length) return;
        document.getElementById('btn-ocr-read').disabled = true;
        document.getElementById('ocr-status').textContent = 'Carregando leitor OCR...';
        try {
          await loadTesseract();
          if (job !== ocrJobId) return;
          const w = await Tesseract.createWorker(document.getElementById('ocr-lang').value, 1, {
            logger: m => {
              if (job === ocrJobId && m.status === 'recognizing text') {
                document.getElementById('ocr-status').textContent = `Lendo... ${Math.round(m.progress * 100)}%`;
              }
            }
          });
          if (job !== ocrJobId) { w.terminate(); return; }
          ocrWorker = w;
          const out = [];
          for (let i = 0; i < pages.length; i++) {
            const { data } = await w.recognize(pages[i]);
            if (job !== ocrJobId) return;
            out.push(data.text.trim());
          }
          const found = out.some(Boolean);
          document.getElementById('ocr-text').value = found ? out.map((t, i) => out.length > 1 ? `--- Página ${i + 1} ---\n${t}` : t).join('\n\n') : '';
          document.getElementById('ocr-status').textContent = found ? 'Leitura concluída! Salve para pesquisar pelo texto.' : 'Nenhum texto encontrado.';
          stopOcr();
        } catch (e) {
          if (job === ocrJobId) { stopOcr(); document.getElementById('ocr-status').textContent = 'Erro ao ler. Verifique a conexão.'; }
        }
      });
      document.getElementById('btn-ocr-copy').addEventListener('click', async () => {
        const val = document.getElementById('ocr-text').value;
        try { await navigator.clipboard.writeText(val); } catch (e) { document.getElementById('ocr-text').select(); document.execCommand('copy'); }
        showToast('Texto copiado!', 'success');
      });
      document.getElementById('btn-ocr-txt').addEventListener('click', () => {
        const val = document.getElementById('ocr-text').value;
        if (val && ocrTargetRec) downloadFile(`${docNameOf(ocrTargetRec).replace(/[^a-zA-Z0-9_-]+/g, '_')}.txt`, val, 'text/plain;charset=utf-8');
      });
      document.getElementById('btn-ocr-save').addEventListener('click', async () => {
        if (!ocrTargetRec) return;
        ocrTargetRec.texto = document.getElementById('ocr-text').value;
        if (!await runDocWrite(() => docsTx('readwrite', s => s.put(ocrTargetRec)))) return;
        showToast('Texto salvo para busca!', 'success');
        loadAndRenderDocs();
      });

      document.getElementById('btn-doc-v-prep').addEventListener('click', () => {
        if (docViewerRec) openDocPrep(docViewerRec);
      });
