(function () {
  var root = document.documentElement;

  var themeBtn = document.querySelector('[data-theme-toggle]');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      localStorage.setItem('theme', next);
    });
  }

  // Konfirmasi sebelum hapus
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      if (!confirm(f.dataset.confirm)) e.preventDefault();
    });
  });

  // ---------- Grafik dashboard: tooltip & tabel ----------
  var chart = document.querySelector('[data-chart]');
  if (chart) {
    var tip = chart.querySelector('[data-tooltip]');
    var svg = chart.querySelector('svg');
    var show = function (g) {
      chart.querySelectorAll('.bar-g.on').forEach(function (x) { x.classList.remove('on'); });
      g.classList.add('on');
      var parts = g.dataset.tip.split('|');
      tip.innerHTML = '';
      var s = document.createElement('strong');
      s.textContent = parts[0];
      tip.appendChild(s);
      parts.slice(1).forEach(function (p) { var d = document.createElement('div'); d.textContent = p; tip.appendChild(d); });
      var hit = g.querySelector('.hit').getBoundingClientRect();
      var bar = g.querySelector('.bar');
      var top = (bar ? bar.getBoundingClientRect().top : hit.bottom) - chart.getBoundingClientRect().top;
      tip.style.left = (hit.left + hit.width / 2 - chart.getBoundingClientRect().left) + 'px';
      tip.style.top = top + 'px';
      tip.hidden = false;
    };
    chart.querySelectorAll('.bar-g').forEach(function (g) {
      g.addEventListener('mouseenter', function () { show(g); });
      g.addEventListener('click', function () { show(g); });
    });
    svg.addEventListener('mouseleave', function () {
      tip.hidden = true;
      chart.querySelectorAll('.bar-g.on').forEach(function (x) { x.classList.remove('on'); });
    });
  }
  var tableBtn = document.querySelector('[data-toggle-table]');
  if (tableBtn) {
    tableBtn.addEventListener('click', function () {
      var t = document.querySelector('[data-chart-table]');
      t.hidden = !t.hidden;
      tableBtn.setAttribute('aria-expanded', String(!t.hidden));
      tableBtn.textContent = t.hidden ? 'Lihat tabel' : 'Sembunyikan tabel';
    });
  }

  // ---------- Form video ----------
  var form = document.querySelector('[data-video-form]');
  if (!form) return;

  // Tampilkan panel sesuai sumber
  var syncSource = function () {
    var val = form.querySelector('input[name=source]:checked').value;
    form.querySelectorAll('[data-source-panel]').forEach(function (p) { p.hidden = p.dataset.sourcePanel !== val; });
  };
  form.querySelectorAll('input[name=source]').forEach(function (r) { r.addEventListener('change', syncSource); });
  syncSource();

  var durationInput = form.querySelector('[data-duration-input]');
  var fmtDuration = function (sec) {
    sec = Math.round(sec);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return h ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  };

  // Pratinjau file video + isi durasi otomatis
  var videoInput = form.querySelector('[data-video-input]');
  var videoPreview = form.querySelector('[data-video-preview]');
  var videoName = form.querySelector('[data-video-name]');
  var objectUrl = null;
  videoInput.addEventListener('change', function () {
    var file = videoInput.files[0];
    if (!file) return;
    videoName.textContent = file.name + ' (' + (file.size / 1048576).toFixed(1) + ' MB)';
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    videoPreview.src = objectUrl;
    videoPreview.hidden = false;
    videoPreview.onloadedmetadata = function () {
      if (isFinite(videoPreview.duration)) durationInput.value = fmtDuration(videoPreview.duration);
    };
    var title = form.querySelector('[data-title-input]');
    if (!title.value) title.value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
  });
  var dz = form.querySelector('[data-dropzone]');
  ['dragenter', 'dragover'].forEach(function (ev) { dz.addEventListener(ev, function () { dz.classList.add('drag'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { dz.addEventListener(ev, function () { dz.classList.remove('drag'); }); });

  // Pratinjau thumbnail YouTube
  var ytInput = form.querySelector('[data-youtube-input]');
  var ytPreview = form.querySelector('[data-youtube-preview]');
  var parseYt = function (s) {
    s = (s || '').trim();
    if (/^[\w-]{11}$/.test(s)) return s;
    var m = s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})/);
    return m ? m[1] : null;
  };
  var syncYt = function () {
    var id = parseYt(ytInput.value);
    ytPreview.hidden = !id;
    if (id) ytPreview.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
  };
  ytInput.addEventListener('input', syncYt);
  syncYt();

  // Pratinjau thumbnail upload
  var thumbInput = form.querySelector('[data-thumb-input]');
  var thumbPreview = form.querySelector('[data-thumb-preview]');
  thumbInput.addEventListener('change', function () {
    var f = thumbInput.files[0];
    if (f) thumbPreview.src = URL.createObjectURL(f);
  });

  // Kirim dengan XHR agar ada progress bar untuk file besar
  var progress = form.querySelector('[data-progress]');
  var bar = form.querySelector('[data-progress-bar]');
  var text = form.querySelector('[data-progress-text]');
  var submit = form.querySelector('[data-submit]');
  form.addEventListener('submit', function (e) {
    if (!window.FormData || !window.XMLHttpRequest) return;
    e.preventDefault();
    var xhr = new XMLHttpRequest();
    xhr.open('POST', form.action);
    xhr.upload.onprogress = function (ev) {
      if (!ev.lengthComputable) return;
      var pct = Math.round((ev.loaded / ev.total) * 100);
      bar.style.width = pct + '%';
      text.textContent = pct < 100 ? 'Mengupload ' + pct + '%' : 'Memproses...';
    };
    xhr.onload = function () {
      if (xhr.responseURL && xhr.responseURL.indexOf(form.action) === -1) {
        window.location.href = xhr.responseURL;
      } else {
        // Ada galat validasi: tampilkan halaman yang dikembalikan server.
        document.open();
        document.write(xhr.responseText);
        document.close();
      }
    };
    xhr.onerror = function () {
      submit.disabled = false;
      progress.hidden = true;
      alert('Upload gagal. Periksa koneksi lalu coba lagi.');
    };
    submit.disabled = true;
    progress.hidden = false;
    xhr.send(new FormData(form));
  });
})();
