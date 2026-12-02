(function () {
  var root = document.documentElement;

  // Mode gelap/terang
  var themeBtn = document.querySelector('[data-theme-toggle]');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      localStorage.setItem('theme', next);
    });
  }

  // Menu kategori di layar kecil
  var navBtn = document.querySelector('[data-nav-toggle]');
  var nav = document.getElementById('main-nav');
  if (navBtn && nav) {
    navBtn.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      navBtn.setAttribute('aria-expanded', String(open));
    });
  }

  // Tanggal hari ini di topbar
  var today = document.querySelector('[data-today]');
  if (today) {
    today.textContent = new Intl.DateTimeFormat('id-ID', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    }).format(new Date());
  }

  // Player: iframe YouTube baru dimuat saat diklik (halaman lebih ringan)
  var player = document.querySelector('[data-player]');
  var tracked = false;
  var trackPlay = function () {
    if (tracked || !player) return;
    tracked = true;
    var url = '/api/videos/' + encodeURIComponent(player.dataset.slug) + '/play';
    if (navigator.sendBeacon) navigator.sendBeacon(url);
    else fetch(url, { method: 'POST', keepalive: true });
  };
  var nativeVideo = player && player.querySelector('[data-native-video]');
  if (nativeVideo) nativeVideo.addEventListener('play', trackPlay);
  var facade = player && player.querySelector('.player-facade');
  if (facade) {
    facade.addEventListener('click', function () {
      trackPlay();
      var iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(player.dataset.youtubeId) + '?autoplay=1&rel=0';
      iframe.title = player.dataset.title;
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      player.replaceChildren(iframe);
    });
  }

  // Salin tautan
  var copyBtn = document.querySelector('[data-copy-link]');
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      var note = document.querySelector('[data-copy-note]');
      var done = function () { if (note) { note.hidden = false; setTimeout(function () { note.hidden = true; }, 2000); } };
      if (navigator.clipboard) {
        navigator.clipboard.writeText(location.href).then(done, function () { prompt('Salin tautan ini:', location.href); });
      } else {
        prompt('Salin tautan ini:', location.href);
      }
    });
  }

  // ---------- Komentar ----------
  var cForm = document.querySelector('[data-comment-form]');
  if (cForm) {
    var cName = cForm.elements.name;
    var cEmail = cForm.elements.email;
    var cBody = cForm.elements.body;
    var cErrors = cForm.querySelector('[data-comment-errors]');
    var cSuccess = cForm.querySelector('[data-comment-success]');
    var cChars = cForm.querySelector('[data-comment-chars]');
    var cSubmit = cForm.querySelector('[data-comment-submit]');
    var numId = new Intl.NumberFormat('id-ID');

    // Ingat nama & email di perangkat ini saja
    try {
      var saved = JSON.parse(localStorage.getItem('commenter') || '{}');
      if (!cName.value && saved.name) cName.value = saved.name;
      if (!cEmail.value && saved.email) cEmail.value = saved.email;
    } catch (e) { /* abaikan */ }

    var updateChars = function () {
      cChars.textContent = numId.format(cBody.value.length) + ' / 2.000';
    };
    cBody.addEventListener('input', updateChars);
    updateChars();

    var showErrors = function (list) {
      cErrors.replaceChildren();
      list.forEach(function (msg) {
        var d = document.createElement('div');
        d.textContent = msg;
        cErrors.appendChild(d);
      });
      cErrors.hidden = !list.length;
    };

    var validate = function () {
      var errs = [];
      var n = cName.value.trim();
      if (n.length < 2 || n.length > 60) errs.push('Nama harus 2–60 karakter.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cEmail.value.trim())) errs.push('Alamat email tidak valid.');
      var b = cBody.value.trim();
      if (b.length < 3 || b.length > 2000) errs.push('Komentar harus 3–2.000 karakter.');
      return errs;
    };

    var addToList = function (c) {
      var list = document.querySelector('[data-comment-list]');
      var li = document.createElement('li');
      li.className = 'comment is-new';
      li.id = 'komentar-' + c.id;
      var av = document.createElement('span');
      av.className = 'avatar';
      av.setAttribute('aria-hidden', 'true');
      av.textContent = c.name.trim().charAt(0).toUpperCase();
      var main = document.createElement('div');
      main.className = 'comment-main';
      var head = document.createElement('div');
      head.className = 'comment-head';
      var strong = document.createElement('strong');
      strong.textContent = c.name;
      var time = document.createElement('time');
      time.className = 'muted';
      time.dateTime = c.createdAt;
      time.textContent = c.when;
      head.append(strong, ' ', time);
      var body = document.createElement('p');
      body.className = 'comment-body';
      body.textContent = c.body;
      main.append(head, body);
      li.append(av, main);
      list.prepend(li);
      document.querySelector('[data-comment-empty]').hidden = true;
      var count = document.querySelector('[data-comment-count]');
      count.textContent = String(Number(count.textContent) + 1);
    };

    cForm.addEventListener('submit', function (e) {
      e.preventDefault();
      cSuccess.hidden = true;
      var errs = validate();
      showErrors(errs);
      if (errs.length) return;

      cSubmit.disabled = true;
      cSubmit.textContent = 'Mengirim...';
      fetch(cForm.action.split('#')[0], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: cName.value, email: cEmail.value, body: cBody.value, website: cForm.elements.website.value
        })
      })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (!data.ok) { showErrors(data.errors || ['Komentar gagal dikirim.']); return; }
          try { localStorage.setItem('commenter', JSON.stringify({ name: cName.value.trim(), email: cEmail.value.trim() })); } catch (err) { /* abaikan */ }
          if (data.comment) addToList(data.comment);
          cBody.value = '';
          updateChars();
          cSuccess.hidden = false;
        })
        .catch(function () { showErrors(['Koneksi bermasalah. Coba lagi.']); })
        .then(function () {
          cSubmit.disabled = false;
          cSubmit.textContent = 'Kirim komentar';
        });
    });
  }

  // Newsletter (demo, tidak mengirim ke mana pun)
  var news = document.querySelector('[data-newsletter]');
  if (news) {
    news.addEventListener('submit', function (e) {
      e.preventDefault();
      news.reset();
      var note = news.querySelector('[data-newsletter-note]');
      if (note) note.hidden = false;
    });
  }
})();
