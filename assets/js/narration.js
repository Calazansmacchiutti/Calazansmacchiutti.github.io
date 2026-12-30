/* Narration: adds a "Listen" button to the header (overview) and to each
   section/project that has an audio file in audio/manifest.json.
   Nothing is shown if the manifest or a file is missing. One audio plays at a time,
   and it stops when the open section changes. */
(function () {
    var LABELS = {
        'en':    { listen: 'Listen', pause: 'Pause', overview: 'Listen to the overview', speed: 'Playback speed' },
        'pt-BR': { listen: 'Ouvir', pause: 'Pausar', overview: 'Ouvir a apresentação', speed: 'Velocidade' },
        'es':    { listen: 'Escuchar', pause: 'Pausar', overview: 'Escuchar la presentación', speed: 'Velocidad' }
    };
    var SPEEDS = [1, 1.25, 1.5, 2];
    var store = {
        get: function () { try { return localStorage.getItem('narration-speed'); } catch (e) { return null; } },
        set: function (v) { try { localStorage.setItem('narration-speed', v); } catch (e) { /* private mode */ } }
    };
    var speed = parseFloat(store.get()) || 1;
    if (SPEEDS.indexOf(speed) < 0) speed = 1;
    var lang = document.documentElement.lang || 'en';
    var decimal = lang === 'en' ? '.' : ',';
    function speedText(s) { return String(s).replace('.', decimal) + '×'; }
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

    function applySpeed() {
        audio.defaultPlaybackRate = speed;
        audio.playbackRate = speed;
        document.querySelectorAll('.listen-speed').forEach(function (b) {
            b.textContent = speedText(speed);
        });
    }

    function makeSpeedButton() {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'listen-speed';
        b.title = t.speed;
        b.setAttribute('aria-label', t.speed);
        b.textContent = speedText(speed);
        b.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
            store.set(speed);
            applySpeed();
        });
        return b;
    }

    // Play/pause button plus the speed control, in one group.
    function makeControls(entry, label, extraClass) {
        var group = document.createElement('span');
        group.className = 'listen-group';
        group.appendChild(makeButton(entry, label, extraClass));
        group.appendChild(makeSpeedButton());
        return group;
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
            applySpeed();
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
        if (current) { current.parentNode.hidden = true; current = null; }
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
                wrap.appendChild(makeControls(entries.overview, t.overview, 'listen-header'));
                anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
            }

            Object.keys(entries).forEach(function (id) {
                if (id === 'overview') return;
                var article = document.getElementById(id);
                var title = article && article.querySelector('h2.major');
                if (!title) return;
                var wrap = document.createElement('div');
                wrap.className = 'listen-row';
                wrap.appendChild(makeControls(entries[id], t.listen));
                title.parentNode.insertBefore(wrap, title.nextSibling);
            });
        })
        .catch(function () { /* no manifest: no buttons */ });
})();
