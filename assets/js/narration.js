/* Narration: adds a "Listen" button to the header (overview) and to each
   section/project that has an audio file in audio/manifest.json.
   Nothing is shown if the manifest or a file is missing. One audio plays at a time,
   and it stops when the open section changes. */
(function () {
    var LABELS = {
        'en':    { listen: 'Listen', pause: 'Pause', overview: 'Listen to the overview' },
        'pt-BR': { listen: 'Ouvir', pause: 'Pausar', overview: 'Ouvir a apresentação' },
        'es':    { listen: 'Escuchar', pause: 'Pausar', overview: 'Escuchar la presentación' }
    };
    var lang = document.documentElement.lang || 'en';
    var t = LABELS[lang] || LABELS.en;

    var ICON_PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>';
    var ICON_PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>';

    var audio = new Audio();
    audio.preload = 'none';
    var current = null;

    function fmt(s) {
        if (!isFinite(s) || s <= 0) return '';
        s = Math.round(s);
        return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
    }

    function render(btn) {
        var playing = btn === current && !audio.paused;
        var label = playing ? t.pause : btn.dataset.label;
        var time = btn === current && audio.currentTime > 0
            ? fmt(audio.duration - audio.currentTime)
            : fmt(+btn.dataset.duration);
        btn.innerHTML = (playing ? ICON_PAUSE : ICON_PLAY) +
            '<span class="listen-label">' + label + '</span>' +
            (time ? '<span class="listen-time">' + time + '</span>' : '');
        btn.classList.toggle('is-playing', playing);
        btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
        btn.style.setProperty('--progress', btn === current && audio.duration
            ? (audio.currentTime / audio.duration * 100) + '%' : '0%');
    }

    function stop() {
        if (!current) return;
        audio.pause();
        var prev = current;
        current = null;
        render(prev);
    }

    function makeButton(entry, label, extraClass) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'listen' + (extraClass ? ' ' + extraClass : '');
        btn.dataset.src = entry.file;
        btn.dataset.label = label;
        btn.dataset.duration = entry.duration || '';
        btn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            if (current === btn) {
                if (audio.paused) audio.play(); else audio.pause();
                return;
            }
            stop();
            current = btn;
            audio.src = btn.dataset.src;
            audio.play();
        });
        render(btn);
        return btn;
    }

    ['play', 'pause', 'timeupdate', 'loadedmetadata'].forEach(function (ev) {
        audio.addEventListener(ev, function () { if (current) render(current); });
    });
    audio.addEventListener('ended', function () {
        var btn = current;
        current = null;
        audio.currentTime = 0;
        if (btn) render(btn);
    });
    audio.addEventListener('error', function () {
        if (current) { current.hidden = true; current = null; }
    });

    // Opening or closing a section changes the hash: stop what is playing.
    window.addEventListener('hashchange', stop);

    fetch('audio/manifest.json', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (manifest) {
            var entries = manifest && manifest[lang];
            if (!entries) return;

            if (entries.overview) {
                var anchor = document.querySelector('#header .locale-line') ||
                             document.querySelector('#header h1');
                var wrap = document.createElement('div');
                wrap.className = 'listen-overview';
                wrap.appendChild(makeButton(entries.overview, t.overview, 'listen-header'));
                anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
            }

            Object.keys(entries).forEach(function (id) {
                if (id === 'overview') return;
                var article = document.getElementById(id);
                var title = article && article.querySelector('h2.major');
                if (!title) return;
                var btn = makeButton(entries[id], t.listen);
                var wrap = document.createElement('div');
                wrap.className = 'listen-row';
                wrap.appendChild(btn);
                title.parentNode.insertBefore(wrap, title.nextSibling);
            });
        })
        .catch(function () { /* no manifest: no buttons */ });
})();
