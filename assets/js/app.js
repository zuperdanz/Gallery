/* ==========================================================
   My Gallery — app.js (versi statis untuk GitHub Pages)
   - Tanpa PHP dan tanpa database.
   - Data foto: photos.json di repositori. File foto: folder photos/.
   - Pemilik upload/hapus langsung ke repositori lewat GitHub API
     (token disimpan hanya di browser pemilik).
   - Kolase "justified rows": rasio asli foto selalu dipertahankan.
   ========================================================== */
(function () {
    'use strict';

    const CFG = Object.assign({
        apiBase: 'https://api.github.com',
        rawBase: 'https://raw.githubusercontent.com',
        dataFile: 'photos.json',
        photosDir: 'photos',
        fullMaxSide: 2560,
        thumbMaxSide: 1000,
        maxFileBytes: 40 * 1024 * 1024,
    }, window.GALLERY_CONFIG || {});

    const $ = (s, el) => (el || document).querySelector(s);
    const gallery = $('#gallery');
    const empty = $('#empty');
    const countEl = $('#count');

    /* ---------- autentikasi pemilik ---------- */
    const AUTH_KEY = 'mygallery_auth';
    function loadAuth() { try { return JSON.parse(localStorage.getItem(AUTH_KEY)); } catch (e) { return null; } }
    function saveAuth(a) { try { localStorage.setItem(AUTH_KEY, JSON.stringify(a)); } catch (e) { /* abaikan */ } }
    function clearAuth() { try { localStorage.removeItem(AUTH_KEY); } catch (e) { /* abaikan */ } }

    let auth = loadAuth();
    const isAdmin = !!(auth && auth.token && auth.owner && auth.repo);

    function guessRepo() {
        if (CFG.owner && CFG.repo) return CFG.owner + '/' + CFG.repo;
        const m = location.hostname.match(/^([^.]+)\.github\.io$/i);
        if (!m) return '';
        const seg = location.pathname.split('/').filter(Boolean)[0];
        const repo = seg && !/\.html?$/i.test(seg) ? seg : m[1] + '.github.io';
        return m[1] + '/' + repo;
    }

    const R = () => '/repos/' + auth.owner + '/' + auth.repo;

    async function gh(path, opts) {
        opts = opts || {};
        const headers = {
            Authorization: 'Bearer ' + auth.token,
            Accept: opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
        };
        if (opts.body) headers['Content-Type'] = 'application/json';
        const res = await fetch(CFG.apiBase + path, {
            method: opts.method || 'GET',
            headers,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
        });
        if (!res.ok) {
            let msg = '';
            try { msg = (await res.json()).message; } catch (e) { /* bukan JSON */ }
            if (res.status === 401) msg = 'Token is invalid or expired. Please log out and log in again.';
            else if (res.status === 403 && !msg) msg = 'Access denied. Check the token permissions.';
            const err = new Error(msg || 'GitHub error ' + res.status);
            err.status = res.status;
            throw err;
        }
        return opts.raw ? res.text() : res.json();
    }

    /* ---------- state ---------- */
    let photos = [];          // terbaru lebih dulu
    const tiles = new Map();  // id -> <figure>
    let io = null;
    let didFirstLayout = false;

    const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const fmtDateLong = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

    function toast(msg, type) {
        const t = document.createElement('div');
        t.className = 'toast' + (type === 'err' ? ' err' : '');
        t.textContent = msg;
        $('#toasts').appendChild(t);
        setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 3600);
    }

    function openModal(el) { el.hidden = false; requestAnimationFrame(() => el.classList.add('open')); }
    function closeModal(el) { el.classList.remove('open'); setTimeout(() => { el.hidden = true; }, 250); }

    /* ---------- data foto ---------- */
    function rawUrl(path) {
        if (!isAdmin) return '';
        return CFG.rawBase + '/' + auth.owner + '/' + auth.repo + '/' + (auth.branch || 'main') + '/' + path;
    }

    function normalize(p) {
        return {
            id: String(p.id),
            path: p.src, thumbPath: p.thumb,
            src: p.src, thumb: p.thumb,
            rawSrc: rawUrl(p.src), rawThumb: rawUrl(p.thumb),
            w: +p.w, h: +p.h, name: p.name || '', date: p.date,
        };
    }

    function parseList(txt) {
        let d;
        try { d = JSON.parse(txt); } catch (e) { throw new Error('photos.json is not valid JSON.'); }
        const arr = Array.isArray(d) ? d : (d && d.photos) || [];
        return arr.filter((p) => p && p.src && p.thumb && p.w > 0 && p.h > 0)
            .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
            .map(normalize);
    }

    async function fetchList() {
        if (isAdmin) {
            // Pemilik: baca langsung dari API supaya selalu terbaru (Pages butuh ±1 menit untuk memperbarui).
            try {
                return parseList(await gh(R() + '/contents/' + CFG.dataFile + '?ref=' + encodeURIComponent(auth.branch || 'main'), { raw: true }));
            } catch (e) {
                if (e.status === 404) return [];
                toast(e.message, 'err');
            }
        }
        const res = await fetch(CFG.dataFile + '?v=' + Date.now(), { cache: 'no-store' });
        if (res.status === 404) return [];
        if (!res.ok) throw new Error('Could not load the gallery data (HTTP ' + res.status + ').');
        return parseList(await res.text());
    }

    /* ---------- tata letak kolase ---------- */
    function layout(animate) {
        const W = gallery.clientWidth;
        if (!W || !photos.length) { gallery.style.height = '0px'; return; }

        const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 8;
        const base = W < 520 ? 150 : W < 900 ? 210 : W < 1400 ? 270 : 320;
        const variation = [1, 1.28, .86, 1.14, .94, 1.38, .8, 1.06];

        gallery.classList.toggle('animate', !!animate);

        let i = 0, row = 0, y = 0;
        const n = photos.length;
        const ar = (p) => p.w / p.h;
        while (i < n) {
            const target = base * variation[row % variation.length];
            let j = i, sumAr = 0;

            while (j < n) {
                const a = ar(photos[j]);
                const cnt = j - i + 1;
                const hWith = (W - gap * (cnt - 1)) / (sumAr + a);
                if (j > i && hWith < target) {
                    const hWithout = (W - gap * (cnt - 2)) / sumAr;
                    if (Math.abs(hWithout - target) < Math.abs(hWith - target)) break;
                    sumAr += a; j++;
                    break;
                }
                sumAr += a; j++;
            }

            const cnt = j - i;
            let h = (W - gap * (cnt - 1)) / sumAr;
            const lastRow = j >= n;
            let justify = true;
            if (lastRow && h > target * 1.2) { h = target; justify = false; }
            h = Math.round(h);

            let x = 0;
            for (let k = i; k < j; k++) {
                const p = photos[k];
                const w = (justify && k === j - 1) ? Math.max(1, W - x) : Math.round(h * ar(p));
                const t = tiles.get(p.id);
                t.style.left = x + 'px';
                t.style.top = y + 'px';
                t.style.width = w + 'px';
                t.style.height = h + 'px';
                x += w + gap;
            }
            y += h + gap;
            i = j; row++;
        }
        gallery.style.height = Math.max(0, y - gap) + 'px';
        didFirstLayout = true;
    }

    /* ---------- tile + lazy loading ---------- */
    function ensureObserver() {
        if (io || !('IntersectionObserver' in window)) return;
        io = new IntersectionObserver((entries) => {
            entries.forEach((e) => { if (e.isIntersecting) { loadTile(e.target); io.unobserve(e.target); } });
        }, { rootMargin: '700px 0px' });
    }

    function loadTile(tile) {
        const img = tile.querySelector('img');
        if (!img || img.src) return;
        const p = photos.find((x) => x.id === tile.dataset.id);
        img.onload = () => tile.classList.add('loaded');
        img.onerror = () => {
            // Foto baru dari pemilik mungkin belum tayang di Pages: coba lewat raw.githubusercontent.
            if (p && p.rawThumb && img.src !== p.rawThumb && !img.dataset.fb) { img.dataset.fb = '1'; img.src = p.rawThumb; return; }
            tile.classList.add('loaded'); tile.style.opacity = .4;
        };
        img.src = img.dataset.src;
    }

    function makeTile(p) {
        const t = document.createElement('figure');
        t.className = 'tile';
        t.tabIndex = 0;
        t.setAttribute('role', 'button');
        t.setAttribute('aria-label', 'Open photo ' + (p.name || ''));
        t.dataset.id = p.id;
        t.dataset.date = fmtDate(p.date);
        const img = document.createElement('img');
        img.alt = p.name || 'Photo';
        img.decoding = 'async';
        img.draggable = false;
        img.dataset.src = p.thumb;
        t.appendChild(img);
        t.addEventListener('click', () => openLightbox(photos.findIndex((x) => x.id === p.id)));
        t.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t.click(); } });
        gallery.appendChild(t);
        tiles.set(p.id, t);
        ensureObserver();
        if (io) io.observe(t); else loadTile(t);
        requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('in')));
        return t;
    }

    function updateMeta() {
        const n = photos.length;
        countEl.textContent = n === 0 ? '' : n + (n === 1 ? ' photo' : ' photos');
        empty.hidden = n !== 0;
        gallery.hidden = n === 0;
    }

    async function load() {
        gallery.classList.add('skeleton');
        const heights = [150, 220, 180, 260, 170, 210, 240, 160];
        gallery.innerHTML = heights.map((h) => '<div class="skel" style="height:' + h + 'px"></div>').join('');
        try {
            const list = await fetchList();
            gallery.classList.remove('skeleton');
            gallery.innerHTML = '';
            photos = list;
            photos.forEach(makeTile);
            updateMeta();
            layout(false);
        } catch (err) {
            gallery.classList.remove('skeleton');
            gallery.innerHTML = '';
            const el = $('#loadError');
            el.textContent = err.message;
            el.hidden = false;
        }
    }

    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => layout(true), 120); });
    window.addEventListener('scroll', () => { $('.nav').classList.toggle('scrolled', window.scrollY > 8); }, { passive: true });

    /* ---------- lightbox ---------- */
    const lb = $('#lb');
    const lbImg = $('#lbImg');
    const lbSpinner = $('#lbSpinner');
    let cur = -1;
    let lbToken = 0;

    function openLightbox(index) {
        if (index < 0) return;
        lb.hidden = false;
        document.body.classList.add('no-scroll');
        requestAnimationFrame(() => lb.classList.add('open'));
        show(index, 0);
    }

    function closeLightbox() {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        lb.classList.remove('open');
        lbImg.classList.remove('show');
        document.body.classList.remove('no-scroll');
        setTimeout(() => { if (!lb.classList.contains('open')) { lb.hidden = true; lbImg.removeAttribute('src'); } }, 300);
        const t = photos[cur] && tiles.get(photos[cur].id);
        cur = -1;
        if (t) t.focus({ preventScroll: true });
    }

    function show(index, dir) {
        if (index < 0 || index >= photos.length) return;
        cur = index;
        const p = photos[index];
        const token = ++lbToken;

        $('#lbCounter').textContent = (index + 1) + ' / ' + photos.length;
        $('#lbCaption').textContent = 'Uploaded ' + fmtDateLong(p.date);
        const dl = $('#lbDownload');
        dl.href = p.src;
        dl.setAttribute('download', p.name || 'photo');
        $('#lbPrev').disabled = index === 0;
        $('#lbNext').disabled = index === photos.length - 1;

        lbImg.classList.remove('show', 'slide-l', 'slide-r');
        if (dir) lbImg.classList.add(dir > 0 ? 'slide-r' : 'slide-l');

        const full = new Image();
        lbSpinner.classList.add('on');
        const apply = () => {
            if (token !== lbToken) return;
            lbSpinner.classList.remove('on');
            lbImg.alt = p.name || '';
            lbImg.src = p.src;
            void lbImg.offsetWidth;
            lbImg.classList.remove('slide-l', 'slide-r');
            lbImg.classList.add('show');
        };
        full.onload = apply;
        full.onerror = () => {
            if (p.rawSrc && p.src !== p.rawSrc) { p.src = p.rawSrc; dl.href = p.src; full.src = p.src; }
            else apply();
        };
        full.src = p.src;
        if (full.complete && full.naturalWidth) apply();

        [index - 1, index + 1].forEach((k) => { if (photos[k]) { const pre = new Image(); pre.src = photos[k].src; } });
    }

    const go = (d) => { const n = cur + d; if (n >= 0 && n < photos.length) show(n, d); };

    $('#lbClose').addEventListener('click', closeLightbox);
    $('#lbPrev').addEventListener('click', () => go(-1));
    $('#lbNext').addEventListener('click', () => go(1));
    $('#lbStage').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeLightbox(); });
    $('#lbFull').addEventListener('click', toggleFullscreen);

    function toggleFullscreen() {
        if (document.fullscreenElement) document.exitFullscreen();
        else if (lb.requestFullscreen) lb.requestFullscreen().catch(() => {});
        else toast('Fullscreen is not supported by this browser.', 'err');
    }

    let sx = null;
    lb.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', (e) => {
        if (sx === null) return;
        const dx = e.changedTouches[0].clientX - sx;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        sx = null;
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
        if (!lb.hidden && lb.classList.contains('open') && $('#confirmModal').hidden) {
            if (e.key === 'Escape') closeLightbox();
            else if (e.key === 'ArrowLeft') go(-1);
            else if (e.key === 'ArrowRight') go(1);
            else if (e.key.toLowerCase() === 'f') toggleFullscreen();
        }
        if (e.key === 'Escape') {
            ['loginModal', 'confirmModal'].forEach((id) => { const m = $('#' + id); if (!m.hidden) closeModal(m); });
        }
    });

    /* ---------- commit ke GitHub (Git Data API) ---------- */
    // Satu commit berisi: file foto baru / penghapusan + photos.json yang diperbarui.
    async function commitChanges(opts) {
        const add = opts.add || [], remove = opts.remove || [];
        const branch = auth.branch || 'main';
        for (let attempt = 0; attempt < 3; attempt++) {
            let ref;
            try { ref = await gh(R() + '/git/ref/heads/' + encodeURIComponent(branch)); }
            catch (e) {
                if (e.status === 404 || e.status === 409) throw new Error('Branch "' + branch + '" not found or repository is empty. Add a file (e.g. README) first.');
                throw e;
            }
            const headSha = ref.object.sha;
            const head = await gh(R() + '/git/commits/' + headSha);

            let current = [];
            try { current = parseRaw(await gh(R() + '/contents/' + CFG.dataFile + '?ref=' + headSha, { raw: true })); }
            catch (e) { if (e.status !== 404) throw e; }

            const next = opts.edit(current);
            const jsonBlob = await gh(R() + '/git/blobs', { method: 'POST', body: { content: JSON.stringify({ photos: next }, null, 1), encoding: 'utf-8' } });

            const tree = [{ path: CFG.dataFile, mode: '100644', type: 'blob', sha: jsonBlob.sha }]
                .concat(add.map((a) => ({ path: a.path, mode: '100644', type: 'blob', sha: a.sha })))
                .concat(remove.map((p) => ({ path: p, mode: '100644', type: 'blob', sha: null })));
            const nt = await gh(R() + '/git/trees', { method: 'POST', body: { base_tree: head.tree.sha, tree } });
            const c = await gh(R() + '/git/commits', { method: 'POST', body: { message: opts.message, tree: nt.sha, parents: [headSha] } });
            try {
                await gh(R() + '/git/refs/heads/' + encodeURIComponent(branch), { method: 'PATCH', body: { sha: c.sha } });
                return next;
            } catch (e) {
                if (e.status === 422 && attempt < 2) continue; // ada commit lain di tengah jalan, ulangi
                throw e;
            }
        }
    }

    function parseRaw(txt) {
        let d; try { d = JSON.parse(txt); } catch (e) { return []; }
        return Array.isArray(d) ? d : (d && d.photos) || [];
    }

    const toEntry = (p) => ({ id: p.id, src: p.path, thumb: p.thumbPath, w: p.w, h: p.h, name: p.name, date: p.date });

    /* ---------- hapus (pemilik) ---------- */
    function confirmDelete() {
        return new Promise((resolve) => {
            const m = $('#confirmModal');
            const done = (v) => { $('#confirmYes').onclick = $('#confirmNo').onclick = null; closeModal(m); resolve(v); };
            $('#confirmYes').onclick = () => done(true);
            $('#confirmNo').onclick = () => done(false);
            m.onclick = (e) => { if (e.target === m) done(false); };
            openModal(m);
            $('#confirmNo').focus();
        });
    }

    async function deletePhoto(index) {
        const p = photos[index];
        if (!p) return;
        if (!(await confirmDelete())) return;
        toast('Deleting…');
        try {
            await commitChanges({
                message: 'Delete photo ' + p.id,
                remove: [p.path, p.thumbPath],
                edit: (list) => list.filter((x) => String(x.id) !== p.id),
            });
        } catch (err) { toast(err.message, 'err'); return; }

        removeLocal(p.id);
        toast('Photo deleted');
        if (!lb.hidden) {
            if (!photos.length) closeLightbox();
            else show(Math.min(index, photos.length - 1), 0);
        }
    }

    function removeLocal(id) {
        const i = photos.findIndex((x) => x.id === id);
        if (i < 0) return;
        const t = tiles.get(id);
        tiles.delete(id);
        photos.splice(i, 1);
        if (t) { t.style.opacity = 0; setTimeout(() => t.remove(), 300); }
        updateMeta();
        layout(true);
    }

    /* ---------- UI status login ---------- */
    document.body.classList.toggle('is-admin', isAdmin);
    $('#year').textContent = new Date().getFullYear();
    $('#btnLogin').hidden = isAdmin;
    $('#btnLogout').hidden = !isAdmin;
    $('#btnUpload').hidden = !isAdmin;
    $('#btnUploadEmpty').hidden = !isAdmin;
    if (isAdmin) $('#emptyText').textContent = 'Upload your first photos and they will arrange themselves into a collage.';
    if (isAdmin) $('#lbDelete').addEventListener('click', () => deletePhoto(cur));

    /* ---------- login / logout ---------- */
    const lm = $('#loginModal');
    $('#btnLogin').addEventListener('click', () => {
        const f = $('#loginForm');
        if (!f.repo.value) f.repo.value = guessRepo();
        openModal(lm);
        setTimeout(() => (f.repo.value ? f.token : f.repo).focus(), 60);
    });
    lm.addEventListener('click', (e) => { if (e.target === lm || e.target.hasAttribute('data-close')) closeModal(lm); });
    $('#loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.currentTarget, err = $('#loginError');
        err.hidden = true;
        const btn = f.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Checking…';
        try {
            const m = f.repo.value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').match(/^([\w.-]+)\/([\w.-]+)/);
            if (!m) throw new Error('Repository must look like username/repository.');
            const tmp = { token: f.token.value.trim(), owner: m[1], repo: m[2] };
            const saved = auth; auth = tmp;
            let info;
            try { info = await gh('/repos/' + tmp.owner + '/' + tmp.repo); }
            catch (ex) { auth = saved; throw new Error(ex.status === 404 ? 'Repository not found, or the token has no access to it.' : ex.status === 401 ? 'Invalid token. Please check it and try again.' : ex.message); }
            if (info.permissions && !info.permissions.push) { auth = saved; throw new Error('This token cannot write to the repository. Give it Contents: Read and write.'); }
            saveAuth({ token: tmp.token, owner: tmp.owner, repo: tmp.repo, branch: info.default_branch || 'main' });
            location.reload();
        } catch (ex) {
            err.textContent = ex.message; err.hidden = false;
            btn.disabled = false; btn.textContent = 'Log in';
        }
    });
    $('#btnLogout').addEventListener('click', () => { clearAuth(); location.reload(); });

    /* ---------- upload (pemilik) ---------- */
    if (isAdmin) setupUpload();

    function setupUpload() {
        const um = $('#uploadModal');
        const dz = $('#dropzone');
        const fi = $('#fileInput');
        const queueEl = $('#queue');
        const OK_EXT = /\.(jpe?g|png|webp)$/i;
        let queue = [];
        let running = false;

        const openUpload = () => openModal(um);
        $('#btnUpload').addEventListener('click', openUpload);
        $('#btnUploadEmpty').addEventListener('click', openUpload);
        um.addEventListener('click', (e) => { if (e.target === um || e.target.hasAttribute('data-close')) closeModal(um); });

        dz.addEventListener('click', () => fi.click());
        dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
        fi.addEventListener('change', () => { addFiles(fi.files); fi.value = ''; });
        ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
        ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
        dz.addEventListener('drop', (e) => { e.stopPropagation(); addFiles(e.dataTransfer.files); });

        const overlay = $('#dragOverlay');
        let depth = 0;
        const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
        window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; if (um.hidden) overlay.hidden = false; } });
        window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; overlay.hidden = true; } });
        window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
        window.addEventListener('drop', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault(); depth = 0; overlay.hidden = true;
            if (um.hidden) openUpload();
            addFiles(e.dataTransfer.files);
        });

        function addFiles(list) {
            const files = Array.from(list);
            if (!files.length) return;
            let skipped = 0;
            files.forEach((file) => {
                const li = document.createElement('li');
                li.innerHTML = '<span class="q-name"></span><span class="q-state"></span><div class="q-bar"><i></i></div>';
                li.querySelector('.q-name').textContent = file.name;
                queueEl.prepend(li);
                const state = li.querySelector('.q-state');
                if (!OK_EXT.test(file.name)) { li.classList.add('err'); state.textContent = 'Unsupported format'; skipped++; return; }
                if (file.size > CFG.maxFileBytes) { li.classList.add('err'); state.textContent = 'File too large (max ' + Math.round(CFG.maxFileBytes / 1048576) + ' MB)'; skipped++; return; }
                queue.push({ file, li });
                state.textContent = 'Waiting…';
            });
            if (skipped) toast(skipped + ' file skipped', 'err');
            run();
        }

        async function run() {
            if (running) return;
            running = true;
            while (queue.length) {
                const batch = queue.splice(0, queue.length);
                const prepared = [];

                for (const item of batch) {
                    const state = item.li.querySelector('.q-state'), bar = item.li.querySelector('.q-bar i');
                    try {
                        state.textContent = 'Optimizing…'; bar.style.width = '15%';
                        const img = await prepareImage(item.file);
                        state.textContent = 'Uploading…'; bar.style.width = '40%';
                        const fullBlob = await gh(R() + '/git/blobs', { method: 'POST', body: { content: await toBase64(img.full), encoding: 'base64' } });
                        bar.style.width = '65%';
                        const thumbBlob = await gh(R() + '/git/blobs', { method: 'POST', body: { content: await toBase64(img.thumb), encoding: 'base64' } });
                        bar.style.width = '85%';
                        state.textContent = 'Ready';

                        const d = new Date();
                        const id = d.getTime().toString(36) + Math.random().toString(36).slice(2, 7);
                        const sub = d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0');
                        const fullPath = CFG.photosDir + '/full/' + sub + '/' + id + '.' + img.fullExt;
                        const thumbPath = CFG.photosDir + '/thumbs/' + sub + '/' + id + '.' + img.thumbExt;
                        const photo = {
                            id, path: fullPath, thumbPath,
                            src: URL.createObjectURL(img.full), thumb: URL.createObjectURL(img.thumb),
                            rawSrc: rawUrl(fullPath), rawThumb: rawUrl(thumbPath),
                            w: img.w, h: img.h,
                            name: item.file.name.replace(/\.[^.]+$/, '').replace(/[^\w .-]/g, '').slice(0, 100) || 'photo',
                            date: d.toISOString(),
                        };
                        prepared.push({ item, photo, adds: [{ path: fullPath, sha: fullBlob.sha }, { path: thumbPath, sha: thumbBlob.sha }] });
                        // tampil langsung di galeri (dari berkas lokal) sementara dipublikasikan
                        photos.unshift(photo);
                        makeTile(photo);
                        updateMeta();
                        layout(didFirstLayout);
                    } catch (err) {
                        item.li.classList.add('err'); bar.style.width = '100%';
                        state.textContent = err.message; state.title = err.message;
                    }
                }

                if (!prepared.length) continue;
                prepared.forEach((x) => { x.item.li.querySelector('.q-state').textContent = 'Publishing…'; });
                try {
                    await commitChanges({
                        message: 'Add ' + prepared.length + (prepared.length === 1 ? ' photo' : ' photos'),
                        add: [].concat(...prepared.map((x) => x.adds)),
                        edit: (list) => prepared.map((x) => toEntry(x.photo)).concat(list.filter((e) => !prepared.some((x) => x.photo.id === String(e.id)))),
                    });
                    prepared.forEach((x) => {
                        x.item.li.classList.add('ok');
                        x.item.li.querySelector('.q-bar i').style.width = '100%';
                        x.item.li.querySelector('.q-state').textContent = 'Done';
                    });
                    toast(prepared.length + (prepared.length === 1 ? ' photo' : ' photos') + ' uploaded');
                } catch (err) {
                    prepared.forEach((x) => {
                        removeLocal(x.photo.id);
                        x.item.li.classList.add('err');
                        x.item.li.querySelector('.q-state').textContent = err.message;
                    });
                    toast(err.message, 'err');
                }
            }
            running = false;
        }
    }

    /* ---------- olah gambar di browser ---------- */
    async function loadBitmap(file) {
        if ('createImageBitmap' in window) {
            try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* coba cara lain */ }
        }
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = () => reject(new Error('Image cannot be read'));
            im.src = url;
        });
    }

    function renderScaled(src, maxSide, flatten) {
        const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
        const r = Math.min(1, maxSide / Math.max(sw, sh));
        const w = Math.max(1, Math.round(sw * r)), h = Math.max(1, Math.round(sh * r));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        if (flatten) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
        ctx.drawImage(src, 0, 0, w, h);
        return c;
    }

    const toBlob = (canvas, type, q) => new Promise((res) => canvas.toBlob(res, type, q));
    const extOf = (blob) => ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' }[blob.type] || 'jpg');

    async function prepareImage(file) {
        const bmp = await loadBitmap(file);
        const isJpeg = /jpe?g$/i.test(file.name) || file.type === 'image/jpeg';
        const fullCanvas = renderScaled(bmp, CFG.fullMaxSide, isJpeg);
        let full = await toBlob(fullCanvas, isJpeg ? 'image/jpeg' : 'image/webp', .88);
        if (!full || (!isJpeg && full.type !== 'image/webp')) { // browser tanpa encoder WebP
            full = await toBlob(renderScaled(bmp, CFG.fullMaxSide, true), 'image/jpeg', .88);
        }
        const thumbCanvas = renderScaled(fullCanvas, CFG.thumbMaxSide, false);
        let thumb = await toBlob(thumbCanvas, 'image/webp', .8);
        if (!thumb || thumb.type !== 'image/webp') thumb = await toBlob(renderScaled(fullCanvas, CFG.thumbMaxSide, true), 'image/jpeg', .82);
        if (!full || !thumb) throw new Error('Could not process this image');
        if (bmp.close) bmp.close();
        return { full, thumb, fullExt: extOf(full), thumbExt: extOf(thumb), w: fullCanvas.width, h: fullCanvas.height };
    }

    function toBase64(blob) {
        return new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result).split(',')[1]);
            fr.onerror = () => reject(new Error('Could not read file'));
            fr.readAsDataURL(blob);
        });
    }

    load();
})();
