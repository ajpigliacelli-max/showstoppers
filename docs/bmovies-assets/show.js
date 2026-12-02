(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const el = Object.fromEntries(
    ["theater", "act", "screen", "placard", "artwork", "kicker", "headline", "deck",
      "extra", "video", "transcript", "action", "prev", "next", "replay", "words",
      "showtime", "fullscreen", "time", "cue-time", "progress-fill", "media-tools",
      "media-status", "archive", "alternate", "open-youtube", "program", "show", "prologue", "opening", "first-film", "gate-status", "gate-title", "play-opening", "backup", "enter", "films", "film-shelf"].map((id) => [id, byId(id)])
  );
  const program = B_MOVIES;
  const assetRoot = new URL("bmovies-assets/", window.location.href);
  let total = 0;
  const starts = program.map(({length}) => {
    const start = total;
    total += length;
    return start;
  });

  let index = 0;
  let phase = "ready";
  let selected = -1;
  let alternate = 0;
  let beatIndex = 0;
  let startedAt = null;
  let reader = null;
  let showTranscript = false;
  let player = null;
  let playbackMonitor = 0;
  let playbackNotice = 0;
  let mediaVersion = 0;
  let apiStarted = false;
  let showtimeStarted = false;
  const current = () => program[index];
  const format = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

  function fields(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function animate(className) {
    el.screen.classList.remove(className);
    void el.screen.offsetWidth;
    el.screen.classList.add(className);
  }

  function paint({art, kicker, title, deck = "", mode = "standard", effect = "", still = ""}) {
    el.screen.dataset.art = art;
    el.placard.hidden = false;
    el.placard.dataset.mode = mode;
    el.kicker.textContent = kicker;
    el.headline.textContent = title;
    el.deck.textContent = deck;
    el.deck.hidden = !deck;
    el.extra.replaceChildren();
    el.artwork.replaceChildren();
    if (effect) {
      const envelope = fields("div", `envelope ${effect}`);
      envelope.setAttribute("aria-hidden", "true");
      el.artwork.append(envelope);
    }
    if (still) {
      const preview = fields("img");
      preview.alt = "YouTube preview of the awards footage";
      preview.src = `https://i.ytimg.com/vi/${still}/hqdefault.jpg`;
      el.artwork.append(preview);
    }
    if (mode === "beat") animate("pan");
    else el.screen.classList.remove("pan");
    animate("pop");
  }

  function setAction(label, disabled = false) {
    el.action.textContent = label;
    el.action.disabled = disabled;
  }

  function setProgress() {
    const running = startedAt === null ? 0 : Math.round((Date.now() - startedAt) / 1000);
    el.time.textContent = `${format(running)} elapsed`;
    el["cue-time"].textContent = `Scheduled · ${format(starts[index])} / ${format(total)}`;
    el["progress-fill"].style.width = `${100 * starts[index] / total}%`;
  }

  function startClock() {
    if (startedAt === null) startedAt = Date.now();
    setProgress();
  }

  function closeReader() {
    if (!reader) return;
    reader.onended = null;
    reader.onerror = null;
    reader.pause();
    reader.removeAttribute("src");
    reader = null;
  }

  function closeVideo() {
    mediaVersion += 1;
    clearInterval(playbackMonitor);
    clearTimeout(playbackNotice);
    if (player) {
      player.destroy();
      player = null;
    }
    el.video.querySelector("video")?.pause();
    el.video.replaceChildren();
    el.video.hidden = true;
    el["media-tools"].hidden = true;
  }

  let gatePlayer = null;
  let gateTimer = 0;
  let gateOpen = true;
  let backupActive = false;
  let gatePlayRequested = false;
  const firstFilmUrl = el["first-film"].getAttribute("src");

  function attachGate() {
    if (!gateOpen || backupActive || gatePlayer || !window.YT?.Player) return;
    gatePlayer = new window.YT.Player(el["first-film"], {events:{
      onReady({target}) {
        if (gateOpen && !backupActive && gatePlayRequested) target.playVideo();
      },
      onStateChange({data}) {
        if (!gateOpen || backupActive) return;
        if (data === 0) enterProgram();
        if (data === 1) { startClock(); el["gate-status"].textContent = "Opening reel · WPIX, New York"; }
        clearTimeout(gateTimer);
        if (data === 3) gateTimer = setTimeout(gateStalled, 6500);
      },
      onError: gateStalled
    }});
  }

  function gateStalled() {
    if (gateOpen && !backupActive) el["gate-status"].textContent = "If the film won’t play, select Play backup montage.";
  }

  function exitGate() {
    gateOpen = false;
    clearTimeout(gateTimer);
    el.opening.pause();
    // Removing the source also stops sound when the third-party API is unavailable.
    if (gatePlayer) { gatePlayer.destroy(); gatePlayer = null; }
    const frame = el.prologue.querySelector("iframe");
    if (frame) frame.remove();
    el.prologue.hidden = true;
    el.show.hidden = false;
  }

  function enterProgram() {
    if (!gateOpen) return;
    exitGate();
    startClock();
    go(1);
    window.scrollTo(0,0);
    el.action.focus({preventScroll:true});
  }

  function showGate() {
    closeReader();
    closeVideo();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    gateOpen = true;
    backupActive = false;
    gatePlayRequested = false;
    el["play-opening"].hidden = false;
    phase = "gate";
    index = 0;
    el.show.hidden = true;
    el.prologue.hidden = false;
    el.opening.hidden = true;
    el.opening.pause();
    el.backup.hidden = false;
    el["gate-title"].textContent = "Chiller Theatre";
    el["gate-status"].textContent = "Press Play in the film to begin.";
    if (!el.prologue.querySelector("iframe")) {
      const frame = el["first-film"].cloneNode(false);
      frame.id = "first-film";
      frame.src = firstFilmUrl;
      frame.hidden = false;
      el.opening.before(frame);
      el["first-film"] = frame;
    }
    window.scrollTo(0,0);
    loadPlayerApi();
    attachGate();
  }

  el["play-opening"].addEventListener("click", () => {
    gatePlayRequested = true;
    el["play-opening"].hidden = true;
    el["gate-status"].textContent = "Starting the WPIX montage…";
    if (gatePlayer?.playVideo) gatePlayer.playVideo();
    else if (!window.YT?.Player) {
      // The embedded player can run even when its separate control API is blocked.
      const url = new URL(firstFilmUrl);
      url.searchParams.set("autoplay", "1");
      el["first-film"].src = url.href;
    }
    gateTimer = setTimeout(gateStalled, 8500);
  });
  el.enter.addEventListener("click", enterProgram);
  el.backup.addEventListener("click", () => {
    backupActive = true;
    el["play-opening"].hidden = true;
    clearTimeout(gateTimer);
    if (gatePlayer) { gatePlayer.destroy(); gatePlayer = null; }
    el.prologue.querySelector("iframe")?.remove();
    el.backup.hidden = true;
    el.opening.hidden = false;
    el["gate-title"].textContent = "Monster Matinee";
    el["gate-status"].textContent = "The archival backup reel";
    el.opening.currentTime = 0;
    el.opening.play().catch(() => { el["gate-status"].textContent = "Press Play in the film to begin."; });
  });
  el.opening.addEventListener("playing", startClock);
  el.opening.addEventListener("ended", enterProgram);
  el.opening.addEventListener("error", () => {
    if (!gateOpen || !backupActive) return;
    el["gate-status"].textContent = "The backup could not load. Enter program to continue to the first history chapter.";
  });

  function go(to, scroll = false) {
    if (to < 0 || to >= program.length) return;
    if (to === 0) { showGate(); return; }
    if (gateOpen) exitGate();
    closeReader();
    closeVideo();
    phase = "ready";
    selected = -1;
    alternate = 0;
    beatIndex = 0;
    index = to;
    el.transcript.hidden = true;
    el.act.textContent = current().act;
    el.prev.disabled = index === 0;
    el.next.disabled = index >= program.length - 1;
    el.replay.disabled = true;
    el.words.hidden = current().kind !== "lesson";
    el.words.setAttribute("aria-pressed", String(showTranscript));
    el.program.querySelector("[aria-current]")?.removeAttribute("aria-current");
    const cueButton = el.program.querySelector(`[data-cue="${to}"]`);
    if (cueButton) {
      cueButton.setAttribute("aria-current", "step");
      cueButton.closest("details").open = true;
    }
    animate("transition");
    drawReady();
    setProgress();
    if (scroll) el.theater.scrollIntoView({block:"start", behavior:"instant"});
  }

  function choices(cue) {
    const list = fields("div", "choices");
    const group = cue.kind === "ballot" ? "Audience ballot" : "Answer choices";
    list.setAttribute("role", "group");
    list.setAttribute("aria-label", group);
    cue.options.forEach((answer, option) => {
      const button = fields("button", "choice");
      button.type = "button";
      button.setAttribute("aria-pressed", String(option === selected));
      button.append(fields("span", "letter", "ABC"[option]), fields("span", "", answer));
      button.addEventListener("click", () => {
        selected = option;
        list.querySelectorAll("button").forEach((choice, i) => {
          choice.setAttribute("aria-pressed", String(i === selected));
        });
        if (cue.kind === "ballot") setAction("Light the Marquee");
      });
      list.append(button);
    });
    el.extra.append(list);
  }

  function drawReady() {
    const cue = current();
    const mode = cue.kind === "quiz" || cue.kind === "ballot" ? cue.kind : "standard";
    paint({
      art:cue.art, kicker:cue.kicker, title:cue.title, deck:cue.deck, mode,
      effect:cue.id === "first-razzie" ? "sealed" : ""
    });
    const actions = {
      clip:"▶ Roll the Clip",
      lesson:"▶ Play Narrated Chapter",
      quiz:cue.id === "first-razzie" ? "Open the Envelope" : "Reveal Answer",
      ballot:"Light the Marquee",
      end:"Back to the Marquee"
    };
    setAction(actions[cue.kind], cue.kind === "ballot");
    if (cue.kind === "clip") {
      const play = fields("button", "clip-play", "▶ Play film");
      play.type = "button";
      play.addEventListener("click", () => playClip());
      el.extra.append(play);
    }
    if (cue.options) choices(cue);
  }

  function reveal() {
    const cue = current();
    phase = "after";
    const ballot = cue.kind === "ballot";
    const title = ballot ? cue.options[selected] : cue.answer;
    const kicker = ballot ? "The audience pick" : cue.id === "first-razzie" ? "Worst Picture · 1981" : "The answer";
    const detail = ballot ? "Tonight’s audience would stay for this one." : cue.detail;
    const poster = ballot ? ["blob", "nancy", "disco"][selected] : cue.revealArt || cue.art;
    paint({art:poster, kicker, title, deck:detail, mode:"reveal",
      effect:cue.id === "first-razzie" ? "open" : ""});
    setAction("Next ›");
  }

  function afterClip() {
    if (phase !== "clip") return;
    const cue = current();
    closeVideo();
    phase = "after";
    paint({art:cue.art, kicker:cue.figures ? "The numbers" : cue.kicker, title:cue.figures ? "Big Crowds. Bigger Bills." : cue.id === "curtain" ? "Two Movies. One Ticket." : cue.title, deck:cue.after, mode:"reveal"});
    if (cue.figures) {
      const figures = fields("div", "figures");
      for (const [amount, label] of cue.figures) {
        const figure = fields("div", "figure");
        figure.append(fields("strong", "", amount), fields("small", "", label));
        figures.append(figure);
      }
      el.extra.append(figures);
    }
    setAction("Next ›");
    el.replay.disabled = false;
  }

  function watchUrl(clip) {
    const url = new URL("https://www.youtube.com/watch");
    url.searchParams.set("v", clip.id);
    if (clip.start) url.searchParams.set("t", `${clip.start}s`);
    return url.href;
  }

  function attachPlayer(iframe, version, clip) {
    if (!window.YT?.Player || version !== mediaVersion || phase !== "clip" || player) return;
    player = new window.YT.Player(iframe, {
      events:{
        onStateChange({data, target}) {
          if (version !== mediaVersion) return;
          if (data === 0) afterClip();
          if (data === 1) {
            if (target.getCurrentTime() > (clip.start || 0) + .25) clearTimeout(playbackNotice);
            el["media-status"].textContent = clip.label;
            if (clip.end) {
              clearInterval(playbackMonitor);
              playbackMonitor = setInterval(() => {
                if (version === mediaVersion && target.getCurrentTime() >= clip.end - .18) afterClip();
              }, 250);
            }
          }
        },
        onAutoplayBlocked() {
          if (version !== mediaVersion) return;
          el["media-status"].textContent = "Press Play in the video window to start.";
        },
        onError() {
          if (version !== mediaVersion) return;
          if (alternate + 1 < current().clips.length) {
            playClip(alternate + 1);
            return;
          }
          el["media-status"].textContent = "The embedded clip is unavailable. Open it on YouTube or continue.";
        }
      }
    });
  }

  function loadPlayerApi() {
    if (apiStarted || window.YT?.Player) return;
    apiStarted = true;
    window.onYouTubeIframeAPIReady = () => {
      attachGate();
      const iframe = el.video.querySelector("iframe");
      if (iframe) attachPlayer(iframe, mediaVersion, current().clips[alternate]);
    };
    const script = fields("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    document.head.append(script);
  }

  function playClip(choice = 0) {
    const cue = current();
    const clip = cue.clips[choice];
    if (!clip) return;
    closeVideo();
    startClock();
    phase = "clip";
    alternate = choice;
    const version = mediaVersion;
    const iframe = fields("iframe");
    iframe.id = "youtube-screen";
    iframe.title = clip.label;
    iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen";
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    const url = new URL(`https://www.youtube.com/embed/${clip.id}`);
    for (const [key, value] of Object.entries({autoplay:1, playsinline:1, rel:0, enablejsapi:1, cc_load_policy:1})) {
      url.searchParams.set(key, value);
    }
    if (location.protocol === "https:" || location.protocol === "http:") url.searchParams.set("origin", location.origin);
    if (clip.start) url.searchParams.set("start", clip.start);
    if (clip.end) url.searchParams.set("end", clip.end);
    iframe.src = url.href;
    el.placard.hidden = true;
    el.video.hidden = false;
    el.video.append(iframe);
    el["media-tools"].hidden = false;
    el["media-status"].textContent = clip.label;
    el.archive.hidden = !cue.archive;
    el.alternate.hidden = cue.clips.length < 2;
    el["open-youtube"].href = watchUrl(clip);
    el.replay.disabled = false;
    setAction("Finish Clip ›");
    animate("transition");
    loadPlayerApi();
    attachPlayer(iframe, version, clip);
    playbackNotice = setTimeout(() => {
      if (version !== mediaVersion || (player?.getCurrentTime?.() || 0) > (clip.start || 0) + .25) return;
      el["media-status"].textContent = "If the clip is still waiting, press Play in the player or open it on YouTube.";
    }, 8500);
  }

  function playArchive() {
    const cue = current();
    if (!cue.archive) return;
    closeVideo();
    const version = mediaVersion;
    const video = fields("video", "archive-player");
    video.src = new URL(`archives/${cue.id}.mp4`, assetRoot);
    video.setAttribute("aria-label", cue.archive);
    video.controls = true;
    video.playsInline = true;
    el.video.hidden = false;
    el.placard.hidden = true;
    el.video.append(video);
    el["media-tools"].hidden = false;
    el.archive.hidden = true;
    el["media-status"].textContent = cue.archive;
    el.alternate.hidden = true;
    el["open-youtube"].href = watchUrl(cue.clips[0]);
    phase = "clip";
    setAction("Finish Clip ›");
    video.addEventListener("ended", () => { if (version === mediaVersion) afterClip(); });
    video.addEventListener("error", () => {
      if (version === mediaVersion) el["media-status"].textContent = "The archival copy could not load. Open on YouTube or finish the clip to continue.";
    });
    video.play().catch(() => {
      if (version === mediaVersion) el["media-status"].textContent = "Press Play in the archival trailer.";
    });
  }

  function playBeat(beatNo) {
    const cue = current();
    const beat = cue.beats[beatNo];
    closeReader();
    beatIndex = beatNo;
    phase = "lesson";
    paint({art:beat.art || cue.art, kicker:beat.stat, title:beat.title, deck:beat.card, mode:"beat", still:beat.still});
    el.transcript.textContent = beat.speech;
    el.transcript.hidden = !showTranscript;
    const audio = new Audio(new URL(`audio/${cue.id}-${beatNo + 1}.mp3?voice=runway-cadence`, assetRoot).href);
    reader = audio;
    el.replay.disabled = false;
    audio.onended = () => {
      if (reader !== audio) return;
      if (beatNo + 1 < cue.beats.length) playBeat(beatNo + 1);
      else finishLesson();
    };
    const showAudioFallback = () => {
      if (reader !== audio) return;
      el.transcript.hidden = false;
      setAction("Continue ›");
    };
    audio.onerror = showAudioFallback;
    audio.play().then(() => {
      if (reader === audio && !audio.paused) setAction("Pause Narration");
    }).catch(showAudioFallback);
  }

  function finishLesson() {
    closeReader();
    phase = "after";
    setAction("Next ›");
  }

  function primary() {
    startClock();
    const cue = current();
    if (phase === "after") {
      go(index + 1);
      return;
    }
    if (phase === "clip") {
      afterClip();
      return;
    }
    if (phase === "lesson") {
      if (el.action.textContent.startsWith("Continue")) {
        if (beatIndex + 1 < cue.beats.length) playBeat(beatIndex + 1);
        else finishLesson();
      } else if (reader.paused) {
        reader.play().then(() => setAction("Pause Narration")).catch(() => {
          el.transcript.hidden = false;
          setAction("Continue ›");
        });
      } else {
        reader.pause();
        setAction("▶ Resume Narration");
      }
      return;
    }
    if (cue.kind === "clip") playClip();
    if (cue.kind === "lesson") {
      setAction("Pause Narration");
      playBeat(0);
    }
    if (cue.kind === "quiz" || (cue.kind === "ballot" && selected >= 0)) reveal();
    if (cue.kind === "end") {
      startedAt = null;
      go(0);
    }
  }

  function createProgram() {
    let recentAct;
    let list;
    for (const [number, cue] of program.entries()) {
      if (cue.act !== recentAct) {
        const details = fields("details", "act-row");
        const summary = fields("summary", "", cue.act);
        summary.append(fields("span", "", cue.act === "Encore" ? "Optional" : format(starts[number])));
        list = fields("div", "cue-list");
        details.append(summary, list);
        el.program.append(details);
        recentAct = cue.act;
      }
      const button = fields("button", "", cue.title);
      button.type = "button";
      button.dataset.cue = number;
      button.addEventListener("click", () => go(number, true));
      list.append(button);
    }
  }

  function selectFilm(number) {
    go(number, true);
    if (number > 0) playClip();
  }

  function createFilmShelf() {
    program.forEach((cue, number) => {
      if (!cue.clips) return;
      const name = cue.id === "curtain" ? "Chiller Theatre · Opening montage"
        : cue.act === "Encore" || ["sandra", "oscar"].includes(cue.id) ? cue.clips[0].label.split(",")[0] : cue.kicker;
      el.films.add(new Option(name, number));
      const tile = fields("button", "film-tile");
      tile.type = "button";
      const picture = fields("img");
      picture.alt = "";
      picture.loading = "lazy";
      picture.src = new URL(`stills/${cue.id}.jpg`, assetRoot).href;
      picture.onerror = () => {
        picture.onerror = null;
        picture.src = new URL(`art/${cue.art}.webp`, assetRoot).href;
      };
      tile.append(picture, fields("span", "", name));
      tile.addEventListener("click", () => selectFilm(number));
      el["film-shelf"].append(tile);
    });
  }
  el.films.addEventListener("change", () => {
    if (!el.films.value) return;
    selectFilm(Number(el.films.value));
    el.films.value = "";
  });

  function showtime() {
    showtimeStarted = !showtimeStarted;
    document.documentElement.classList.toggle("showtime", showtimeStarted);
    el.showtime.setAttribute("aria-pressed", String(showtimeStarted));
    el.showtime.textContent = showtimeStarted ? "Exit Showtime" : "Showtime";
    window.scrollTo({top:0, behavior:"instant"});
  }

  function fullScreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (el.theater.requestFullscreen) {
      el.theater.requestFullscreen().catch(() => {
        if (!showtimeStarted) showtime();
      });
    } else if (!showtimeStarted) showtime();
  }

  el.action.addEventListener("click", primary);
  el.prev.addEventListener("click", () => go(index - 1));
  el.next.addEventListener("click", () => go(index + 1));
  el.replay.addEventListener("click", () => {
    if (current().kind === "clip") playClip(alternate);
    if (current().kind === "lesson") playBeat(0);
  });
  el.words.addEventListener("click", () => {
    showTranscript = !showTranscript;
    el.words.setAttribute("aria-pressed", String(showTranscript));
    if (phase === "lesson" || phase === "after") el.transcript.hidden = !showTranscript;
  });
  el.archive.addEventListener("click", playArchive);
  el.alternate.addEventListener("click", () => playClip((alternate + 1) % current().clips.length));
  el.showtime.addEventListener("click", showtime);
  el.fullscreen.addEventListener("click", fullScreen);
  document.addEventListener("fullscreenchange", () => {
    el.fullscreen.textContent = document.fullscreenElement ? "Exit full screen" : "⛶ Full screen";
  });
  document.addEventListener("keydown", (event) => {
    if (gateOpen) return;
    if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented ||
        event.target.closest("button, a, summary, input, textarea, select")) return;
    if (event.key === "ArrowRight") go(index + 1);
    else if (event.key === "ArrowLeft") go(index - 1);
    else if (event.key.toLowerCase() === "f") fullScreen();
    else if (event.code === "Space") primary();
    else return;
    event.preventDefault();
  });

  createProgram();
  createFilmShelf();
  showGate();
  setInterval(setProgress, 1000);
  window.addEventListener("load", () => {
    for (const name of new Set(program.flatMap((cue) => [cue.art, cue.revealArt, ...(cue.beats || []).map((beat) => beat.art)].filter(Boolean)))) {
      if (name !== "marquee") new Image().src = new URL(`art/${name}.webp`, assetRoot).href;
    }
  }, {once:true});
})();
