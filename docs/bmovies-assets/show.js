(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const el = Object.fromEntries(
    ["theater", "act", "screen", "placard", "artwork", "kicker", "headline", "deck",
      "extra", "video", "transcript", "action", "prev", "next", "replay", "words",
      "showtime", "fullscreen", "time", "cue-time", "progress-fill", "media-tools",
      "media-status", "alternate", "open-youtube", "program"].map((id) => [id, byId(id)])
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
    el.video.replaceChildren();
    el.video.hidden = true;
    el["media-tools"].hidden = true;
  }

  function go(to, scroll = false) {
    if (to < 0 || to >= program.length) return;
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
    if (cue.id === "curtain") {
      paint({art:cue.art, kicker:"Saturday matinee", title:"B Movies", deck:"Flying saucers, big stars, and bad news at the box office.", mode:"cover"});
      el.headline.append(fields("span", "", "& Box-Office Bombs"));
      setAction("▶ Raise the Curtain");
      return;
    }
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
            clearTimeout(playbackNotice);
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
    el.alternate.hidden = cue.clips.length < 2;
    el["open-youtube"].href = watchUrl(clip);
    el.replay.disabled = false;
    setAction("Finish Clip ›");
    animate("transition");
    loadPlayerApi();
    attachPlayer(iframe, version, clip);
    playbackNotice = setTimeout(() => {
      if (version === mediaVersion) el["media-status"].textContent = "If playback hasn’t started, press Play in the video or open it on YouTube.";
    }, 12000);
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
    const audio = new Audio(new URL(`audio/${cue.id}-${beatNo + 1}.mp3`, assetRoot).href);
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
  el.alternate.addEventListener("click", () => playClip((alternate + 1) % current().clips.length));
  el.showtime.addEventListener("click", showtime);
  el.fullscreen.addEventListener("click", fullScreen);
  document.addEventListener("fullscreenchange", () => {
    el.fullscreen.textContent = document.fullscreenElement ? "Exit full screen" : "⛶ Full screen";
  });
  document.addEventListener("keydown", (event) => {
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
  go(0);
  setInterval(setProgress, 1000);
  window.addEventListener("load", () => {
    for (const name of new Set(program.flatMap((cue) => [cue.art, cue.revealArt, ...(cue.beats || []).map((beat) => beat.art)].filter(Boolean)))) {
      if (name !== "marquee") new Image().src = new URL(`art/${name}.webp`, assetRoot).href;
    }
  }, {once:true});
})();
