/* AI 비서실 대시보드 (피클 × 메타 뮤즈)
   - Google 로그인 게이트 · 세션 토큰은 sessionStorage에만
   - 탭 1 비서실 지시: 1회 질문 · 25초 폴링 · 화면 표시 즉시 ack
   - 탭 2 에이전트 채팅방: 28초 피드 동기화 · 말풍선 · 4/6/8턴 회의
   - 비밀값 없음: config.js에는 GOOGLE_CLIENT_ID·RELAY_URL만
*/
(() => {
  "use strict";

  const CONFIG = window.AI_OFFICE_CONFIG || {};
  const RELAY = String(CONFIG.RELAY_URL || "").replace(/\/+$/, "");
  const CLIENT_ID = String(CONFIG.GOOGLE_CLIENT_ID || "").trim();
  const CONFIGURED = Boolean(RELAY && CLIENT_ID);

  const KEY = {
    session: "ai-office.session",
    mode: "ai-office.mode",
    turns: "ai-office.turns",
    target: "ai-office.target",
    desk: "ai-office.desk",
    tidy: "ai-office.tidy",
    tab: "ai-office.tab",
  };

  const POLL_ROOM_MS = 28000;
  const POLL_DESK_MS = 25000;
  const MEETING_MINUTES = { 4: 10, 6: 15, 8: 20 };

  const SPEAKER = {
    pickle: { name: "피클AI", avatar: "🥒", cls: "pickle" },
    muse: { name: "메타 뮤즈", avatar: "✨", cls: "muse" },
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const state = {
    session: null,
    tab: "desk",
    mode: "single",
    turns: 4,
    target: "web",
    roomItems: [],
    roomSig: "",
    desk: [],
    tidy: false,
    lastSync: null,
    busy: false,
    roomTimer: null,
    deskTimer: null,
  };

  /* ── 작은 도우미 ───────────────────────────────────────────── */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function speakerOf(source) {
    return source === "pickle" ? SPEAKER.pickle : SPEAKER.muse;
  }

  function timeOf(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  function relTime(ms) {
    if (!ms) return "아직";
    const diff = Math.max(0, Date.now() - ms);
    if (diff < 30000) return "방금";
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return "30초 전";
    if (minutes < 60) return `${minutes}분 전`;
    return `${Math.floor(minutes / 60)}시간 전`;
  }

  function todayLabel() {
    return new Date().toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
  }

  let toastTimer = null;
  function toast(message) {
    const node = $("#toast");
    if (!node) return;
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      node.hidden = true;
    }, 3200);
  }

  /* ── API ───────────────────────────────────────────────────── */
  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.name = "ApiError";
      this.status = status || 0;
    }
  }

  async function api(path, options = {}) {
    if (!RELAY) throw new ApiError("릴레이 주소가 설정되지 않았어요", 0);
    const { method = "GET", body, timeout = 20000 } = options;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    const headers = { Accept: "application/json" };
    if (state.session && state.session.token) headers.Authorization = `Bearer ${state.session.token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";

    let response;
    try {
      response = await fetch(RELAY + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (error) {
      throw new ApiError("서버에 연결하지 못했어요. Render가 잠들었을 수 있어요.", 0);
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401) {
      handleUnauthorized();
      throw new ApiError("세션이 만료됐어요", 401);
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }

    if (!response.ok) {
      let message = `요청에 실패했어요 (${response.status})`;
      if (response.status === 429) message = "요청이 잠깐 몰렸어요. 조금 뒤에 다시 시도해 주세요.";
      else if (data && typeof data.detail === "string") message = data.detail;
      else if (data && Array.isArray(data.detail) && data.detail.length) message = "입력값을 확인해 주세요";
      throw new ApiError(message, response.status);
    }
    return data || {};
  }

  /* ── 세션 ──────────────────────────────────────────────────── */
  function loadSession() {
    try {
      const raw = sessionStorage.getItem(KEY.session);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.token) return null;
      if (parsed.exp && Date.now() > parsed.exp) {
        sessionStorage.removeItem(KEY.session);
        return null;
      }
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function saveSession(session) {
    state.session = session;
    try {
      if (session) sessionStorage.setItem(KEY.session, JSON.stringify(session));
      else sessionStorage.removeItem(KEY.session);
    } catch (error) {
      /* 저장 공간이 막혀도 이번 세션은 동작한다 */
    }
  }

  function handleUnauthorized() {
    if (!state.session && !$("#screen-login").hidden) return;
    stopPolling();
    saveSession(null);
    showScreen("login");
    setLoginNote("세션이 만료됐어요. 다시 로그인해 주세요.");
    initGoogle();
  }

  /* ── 화면 전환 ─────────────────────────────────────────────── */
  function showScreen(name) {
    $("#screen-setup").hidden = name !== "setup";
    $("#screen-login").hidden = name !== "login";
    $("#screen-app").hidden = name !== "app";
    document.body.classList.toggle("is-app", name === "app");
  }

  function setLoginNote(text) {
    const node = $("#loginNote");
    if (node) node.textContent = text;
  }

  /* ── Google 로그인 ─────────────────────────────────────────── */
  let googlePoller = null;

  function initGoogle() {
    if (!CLIENT_ID) return;
    if (googlePoller) clearInterval(googlePoller);
    let tries = 0;
    googlePoller = setInterval(() => {
      tries += 1;
      const gsi = window.google && window.google.accounts && window.google.accounts.id;
      if (gsi) {
        clearInterval(googlePoller);
        googlePoller = null;
        try {
          gsi.initialize({
            client_id: CLIENT_ID,
            callback: onGoogleCredential,
            auto_select: false,
            cancel_on_tap_outside: true,
            ux_mode: "popup",
          });
          const slot = $("#gsiButton");
          slot.innerHTML = "";
          const slotWidth = Math.round(slot.getBoundingClientRect().width || 0);
          const buttonWidth = Math.max(200, Math.min(320, slotWidth || 312));
          gsi.renderButton(slot, {
            type: "standard",
            theme: "outline",
            size: "large",
            shape: "pill",
            text: "signin_with",
            logo_alignment: "left",
            locale: "ko",
            width: buttonWidth,
          });
          $("#retryGoogle").hidden = true;
        } catch (error) {
          googleFailed();
        }
      } else if (tries > 40) {
        clearInterval(googlePoller);
        googlePoller = null;
        googleFailed();
      }
    }, 250);
  }

  function googleFailed() {
    setLoginNote("구글 로그인 스크립트를 불러오지 못했어요. 광고 차단을 끄고 다시 시도해 주세요.");
    const retry = $("#retryGoogle");
    if (retry) retry.hidden = false;
  }

  async function onGoogleCredential(response) {
    const idToken = response && response.credential;
    if (!idToken) {
      setLoginNote("구글 로그인 응답이 비어 있어요. 다시 시도해 주세요.");
      return;
    }
    setLoginNote("로그인 확인 중…");
    try {
      const data = await api("/api/auth/google", { method: "POST", body: { id_token: idToken } });
      saveSession({
        token: data.session_token,
        email: data.email,
        exp: Date.now() + (Number(data.expires_in) || 86400) * 1000,
      });
      enterApp();
      toast(`${data.email} 로 로그인했어요`);
    } catch (error) {
      if (error.status === 403) {
        setLoginNote("이 계정은 허용 목록에 없어요. 서버의 ALLOWED_EMAILS를 확인해 주세요.");
      } else if (error.status === 503) {
        setLoginNote("서버 설정이 아직 비어 있어요(ALLOWED_EMAILS · GOOGLE_CLIENT_ID).");
      } else {
        setLoginNote(error.message || "로그인하지 못했어요");
      }
    }
  }

  function logout() {
    stopPolling();
    saveSession(null);
    try {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.disableAutoSelect();
      }
    } catch (error) {
      /* noop */
    }
    showScreen("login");
    setLoginNote("로그아웃했어요. 허용된 구글 계정으로 다시 로그인해 주세요.");
    initGoogle();
  }

  function enterApp() {
    showScreen("app");
    applyPrefs();
    switchTab(state.tab, { silent: true });
    renderDesk();
    updateCounts();
    startPolling();
    syncRoom({ force: true });
    syncDesk();
  }

  /* ── 환경설정(sessionStorage) ───────────────────────────────── */
  function loadPrefs() {
    try {
      const mode = sessionStorage.getItem(KEY.mode);
      if (mode === "meeting" || mode === "single") state.mode = mode;
      const turns = Number(sessionStorage.getItem(KEY.turns));
      if ([4, 6, 8].includes(turns)) state.turns = turns;
      const target = sessionStorage.getItem(KEY.target);
      if (target === "web" || target === "pickle") state.target = target;
      const tidy = sessionStorage.getItem(KEY.tidy);
      state.tidy = tidy === "1";
      const tab = sessionStorage.getItem(KEY.tab);
      if (tab === "room" || tab === "desk") state.tab = tab;
      const desk = JSON.parse(sessionStorage.getItem(KEY.desk) || "[]");
      if (Array.isArray(desk)) state.desk = desk.filter((card) => card && card.id).slice(0, 30);
    } catch (error) {
      /* 기본값 유지 */
    }
  }

  function store(key, value) {
    try {
      sessionStorage.setItem(key, String(value));
    } catch (error) {
      /* noop */
    }
  }

  function saveDesk() {
    try {
      sessionStorage.setItem(KEY.desk, JSON.stringify(state.desk.slice(0, 30)));
    } catch (error) {
      /* noop */
    }
  }

  function applyPrefs() {
    // 모드
    $$(".mode").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.mode === state.mode);
    });
    $("#turnPills").hidden = state.mode !== "meeting";
    $("#composerTarget").hidden = state.mode === "meeting";
    $$("#turnPills .pill").forEach((pill) => {
      pill.classList.toggle("is-active", Number(pill.dataset.turns) === state.turns);
    });

    // 대상
    $$("[data-target]").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.target === state.target);
    });

    // 안내 문구 · placeholder
    const roomInput = $("#roomInput");
    const deskInput = $("#deskInput");
    if (state.mode === "meeting") {
      roomInput.placeholder = "회의 안건을 적어 주세요…";
      $("#roomHint").textContent = `자동 회의 ${state.turns}턴 · 두 AI가 번갈아 답해요 · 약 ${MEETING_MINUTES[state.turns] || 10}분`;
      $("#deskHint").textContent = "답이 오면 여기 카드에 쌓여요";
    } else {
      roomInput.placeholder = state.target === "pickle" ? "피클AI에게 물어보기…" : "메타 뮤즈에게 물어보기…";
      $("#roomHint").textContent =
        state.target === "pickle"
          ? "피클은 5분 주기로 확인해요 · 답은 한 번"
          : "뮤즈는 1분 안에 답해요 · 답은 한 번";
      $("#deskHint").textContent = state.target === "pickle" ? "피클은 5분 주기로 확인해요" : "뮤즈는 1분 안에 답해요";
    }
    if (deskInput) {
      deskInput.placeholder = state.target === "pickle" ? "피클AI에게 물어보기…" : "메타 뮤즈에게 물어보기…";
    }

    // 정리 모드
    $("#tidyBtn").setAttribute("aria-pressed", state.tidy ? "true" : "false");
    $("#undoTidyBtn").disabled = !state.tidy;

    // 탭 표시
    $$(".tab").forEach((button) => {
      const active = button.dataset.tab === state.tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    $("#tabIndicator").style.transform = state.tab === "room" ? "translateX(100%)" : "translateX(0)";
  }

  function switchTab(tab, options = {}) {
    state.tab = tab === "room" ? "room" : "desk";
    store(KEY.tab, state.tab);
    $("#panel-desk").hidden = state.tab !== "desk";
    $("#panel-room").hidden = state.tab !== "room";
    applyPrefs();
    if (!options.silent) {
      if (state.tab === "room") {
        syncRoom();
        scrollToBottom();
        ackVisibleReplies(buildModels(state.roomItems));
      } else {
        syncDesk();
      }
    }
  }

  /* ── 폴링 ──────────────────────────────────────────────────── */
  function startPolling() {
    stopPolling();
    state.roomTimer = setInterval(() => {
      if (!document.hidden) syncRoom();
    }, POLL_ROOM_MS);
    state.deskTimer = setInterval(() => {
      if (!document.hidden) syncDesk();
    }, POLL_DESK_MS);
  }

  function stopPolling() {
    if (state.roomTimer) clearInterval(state.roomTimer);
    if (state.deskTimer) clearInterval(state.deskTimer);
    state.roomTimer = null;
    state.deskTimer = null;
  }

  function setSync(mode) {
    const dot = $("#syncDot");
    const label = $("#syncLabel");
    if (!dot || !label) return;
    dot.classList.toggle("is-off", mode === "off");
    dot.classList.toggle("is-stale", mode === "stale");
    label.textContent = mode === "off" ? "연결 끊김" : `동기화 ${relTime(state.lastSync)}`;
  }

  async function syncRoom(options = {}) {
    if (!state.session) return;
    try {
      const data = await api("/api/agent-chat/feed?limit=120");
      state.roomItems = Array.isArray(data.items) ? data.items : [];
      state.lastSync = Date.now();
      setSync("ok");
      renderRoom({ force: Boolean(options.force) });
      updateCounts();
    } catch (error) {
      if (error.status !== 401) setSync("off");
    }
  }

  async function syncDesk() {
    if (!state.session) return;
    try {
      const data = await api("/api/muse-chat/replies?limit=100");
      const replies = new Map((data.items || []).map((item) => [item.id, item]));
      let changed = false;
      const toAck = [];

      state.desk.forEach((card) => {
        const item = replies.get(card.id);
        if (!item) return;
        if (item.status === "done" && card.answer !== item.reply) {
          card.answer = item.reply;
          card.answeredAt = item.replied_at;
          changed = true;
        }
        if (item.status === "done" && !card.acked) toAck.push(card.id);
      });

      if (changed) {
        saveDesk();
        renderDesk();
      }
      if (toAck.length) {
        state.desk.forEach((card) => {
          if (toAck.includes(card.id)) card.acked = true;
        });
        saveDesk();
        ackItems(toAck);
      }
      updateCounts();
    } catch (error) {
      /* 다음 주기에 재시도 */
    }
  }

  async function ackItems(ids) {
    if (!ids.length) return;
    try {
      await api("/api/muse-chat/ack", { method: "POST", body: { ids } });
    } catch (error) {
      /* 확인 실패는 조용히 넘기고 다음 동기화에서 다시 시도 */
    }
  }

  /* ── 채팅방 렌더 ───────────────────────────────────────────── */
  function buildModels(items) {
    const models = [];
    items.forEach((item) => {
      const meeting = Boolean(item.meeting_id);
      const index = Number(item.turn_index) || 1;
      const total = Number(item.max_turns) || 1;
      const speaker = speakerOf(item.source);

      if (!meeting) {
        models.push({ kind: "me", id: item.id, text: item.message, at: item.created_at });
      } else if (index === 1) {
        models.push({
          kind: "me",
          id: item.id,
          text: item.topic || stripHeader(item.message),
          at: item.created_at,
          turn: { index, total },
        });
      } else if (!state.tidy) {
        models.push({
          kind: "relay",
          id: `${item.id}-relay`,
          index,
          total,
          to: speaker,
          pending: item.status === "pending",
        });
      }

      if (item.status === "done" && item.reply) {
        models.push({
          kind: speaker.cls,
          id: `${item.id}-reply`,
          text: item.reply,
          at: item.replied_at,
          turn: meeting ? { index, total } : null,
        });
      } else if (item.status === "pending" && (!meeting || index === 1)) {
        models.push({
          kind: "waiting",
          id: `${item.id}-waiting`,
          speaker,
        });
      }
    });
    return models;
  }

  function stripHeader(message) {
    return String(message || "")
      .replace(/^\[자동 회의 \d+\/\d+\]\s*/, "")
      .split("\n")[0]
      .trim();
  }

  function renderRoom(options = {}) {
    const signature =
      state.roomItems.map((item) => `${item.id}:${item.status}:${item.replied_at || ""}`).join("|") +
      (state.tidy ? "|tidy" : "");
    if (!options.force && signature === state.roomSig) {
      renderStatusline();
      return;
    }
    state.roomSig = signature;

    const box = $("#messages");
    const nearBottom = isNearBottom(box);
    box.innerHTML = "";

    const models = buildModels(state.roomItems);
    if (!models.length) {
      box.appendChild(emptyRoom());
    } else {
      box.appendChild(el("div", "day-divider", todayLabel()));
      models.forEach((model) => box.appendChild(renderModel(model)));
    }

    renderStatusline();
    if (nearBottom || options.force) scrollToBottom();
    ackVisibleReplies(models);
  }

  // 채팅방에 실제로 보인 답변은 확인 처리해 서버 보관에서도 정리되게 한다.
  function ackVisibleReplies(models) {
    if (state.tab !== "room" || document.hidden) return;
    const ids = models
      .filter((model) => (model.kind === "pickle" || model.kind === "muse") && model.id.endsWith("-reply"))
      .map((model) => model.id.replace(/-reply$/, ""));
    const unacked = ids.filter((id) => {
      const item = state.roomItems.find((entry) => entry.id === id);
      return item && item.status === "done" && !item.acked;
    });
    if (!unacked.length) return;
    unacked.forEach((id) => {
      const item = state.roomItems.find((entry) => entry.id === id);
      if (item) item.acked = true;
    });
    ackItems(unacked);
  }

  function renderModel(model) {
    if (model.kind === "relay") {
      const node = el("div", "relay" + (model.pending ? " is-pending" : ""));
      node.appendChild(document.createTextNode(
        `🤝 회의 ${model.index}/${model.total} · ${model.to.name}에게 ${model.pending ? "전달 중" : "전달 완료"}`
      ));
      if (model.pending) {
        const dots = el("span", "relay-dots");
        dots.appendChild(el("i"));
        dots.appendChild(el("i"));
        node.appendChild(dots);
      }
      return node;
    }

    const mine = model.kind === "me";
    const row = el("div", "msg" + (mine ? " msg--me" : ""));

    const avatar = el(
      "div",
      `avatar avatar--${mine ? "me" : model.kind}`,
      mine ? "나" : model.kind === "waiting" ? model.speaker.avatar : speakerOf(model.kind).avatar
    );
    row.appendChild(avatar);

    const body = el("div", "msg-body");
    const meta = el("div", "meta");
    if (model.turn) meta.appendChild(el("span", "turn-chip", `회의 ${model.turn.index}/${model.turn.total}`));
    const name = mine ? "나" : model.kind === "waiting" ? model.speaker.name : speakerOf(model.kind).name;
    const time = model.at ? timeOf(model.at) : "";
    meta.appendChild(el("span", null, time ? `${name} · ${time}` : name));
    body.appendChild(meta);

    if (model.kind === "waiting") {
      const bubble = el("div", "bubble bubble--waiting");
      const dots = el("span", "dots");
      dots.appendChild(el("i"));
      dots.appendChild(el("i"));
      dots.appendChild(el("i"));
      bubble.appendChild(dots);
      bubble.appendChild(el("span", "sr-only", `${model.speaker.name} 답변 작성 중`));
      body.appendChild(bubble);
    } else {
      body.appendChild(el("div", `bubble bubble--${mine ? "me" : model.kind}`, model.text));
    }

    row.appendChild(body);
    return row;
  }

  function renderStatusline() {
    const line = $("#roomStatus");
    const text = $("#roomStatusText");
    if (!line || !text) return;
    const pending = state.roomItems.filter((item) => item.status === "pending");
    line.classList.toggle("is-waiting", pending.length > 0);

    if (pending.length) {
      const first = pending[0];
      const speaker = speakerOf(first.source);
      const wait = first.source === "pickle" ? "보통 5분" : "보통 1분";
      text.textContent = `다음 답변을 기다려요 · ${speaker.name} (${wait})`;
    } else if (state.roomItems.length) {
      text.textContent = `모든 답변이 도착했어요 · 동기화 ${relTime(state.lastSync)}`;
    } else {
      text.textContent = "28초마다 동기화 · 첫 메시지를 보내 보세요";
    }
  }

  function emptyRoom() {
    const box = el("div", "empty");
    box.appendChild(el("div", "empty-emoji", "🫧"));
    box.appendChild(el("b", null, "아직 대화가 비어 있어요"));
    box.appendChild(el("span", null, "질문을 보내면 뮤즈(1분) 또는 피클(5분)이 답해요.\n회의를 켜면 4·6·8턴 동안 두 AI가 번갈아 이어 갑니다."));
    return box;
  }

  function isNearBottom(box) {
    return box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  }

  function scrollToBottom() {
    const box = $("#messages");
    if (!box) return;
    box.scrollTop = box.scrollHeight;
    requestAnimationFrame(() => {
      box.scrollTop = box.scrollHeight;
    });
  }

  /* ── 비서실 지시 렌더 ──────────────────────────────────────── */
  function renderDesk() {
    const box = $("#deskCards");
    if (!box) return;
    box.innerHTML = "";
    $("#deskCountInline").textContent = String(state.desk.length);

    if (!state.desk.length) {
      const empty = el("div", "empty");
      empty.appendChild(el("div", "empty-emoji", "🗂"));
      empty.appendChild(el("b", null, "아직 보낸 지시가 없어요"));
      empty.appendChild(
        el("span", null, "한 번 묻고 답을 카드로 받아 보세요.\n답이 와도 창을 닫으면 카드는 사라지고, 답 자체는 서버에 남아요.")
      );
      box.appendChild(empty);
      return;
    }

    state.desk.forEach((card) => {
      const node = el("article", "desk-card");

      const top = el("div", "desk-card-top");
      const target = el(
        "span",
        `desk-target desk-target--${card.target === "pickle" ? "pickle" : "muse"}`,
        card.target === "pickle" ? "🥒 피클AI" : "✨ 메타 뮤즈"
      );
      top.appendChild(target);
      top.appendChild(
        el("span", `state-pill state-pill--${card.answer ? "done" : "wait"}`, card.answer ? "답변 도착" : "답변 대기")
      );
      top.appendChild(el("span", "desk-time", timeOf(card.answeredAt || card.createdAt)));
      node.appendChild(top);

      node.appendChild(el("p", "desk-question", card.question));

      if (card.answer) {
        node.appendChild(el("div", "desk-answer", card.answer));
      } else {
        const wait = el("div", "desk-answer is-empty");
        const dots = el("span", "dots");
        dots.appendChild(el("i"));
        dots.appendChild(el("i"));
        dots.appendChild(el("i"));
        wait.appendChild(dots);
        wait.appendChild(document.createTextNode(" 답을 기다리는 중이에요. 창을 닫아도 답은 서버에 남아요."));
        node.appendChild(wait);
      }

      box.appendChild(node);
    });
  }

  function updateCounts() {
    const pending = state.roomItems.filter((item) => item.status === "pending").length;
    const deskWaiting = state.desk.filter((card) => !card.answer).length;

    const roomCount = $("#roomCount");
    const deskCount = $("#deskCount");
    if (roomCount) {
      roomCount.textContent = String(pending);
      roomCount.classList.toggle("is-hot", pending > 0);
    }
    if (deskCount) {
      deskCount.textContent = String(deskWaiting);
      deskCount.classList.toggle("is-hot", deskWaiting > 0);
    }
  }

  /* ── 보내기 ────────────────────────────────────────────────── */
  function autoGrow(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 132)}px`;
  }

  function setBusy(busy) {
    state.busy = busy;
    $("#roomSend").disabled = busy;
    $("#deskSend").disabled = busy;
  }

  async function sendRoom(event) {
    if (event) event.preventDefault();
    if (state.busy) return;
    const input = $("#roomInput");
    const text = input.value.trim();
    if (!text) {
      input.focus();
      return;
    }

    const body =
      state.mode === "meeting"
        ? { message: text, meeting_turns: state.turns }
        : { message: text, source: state.target, meeting_turns: 1 };

    setBusy(true);
    try {
      const data = await api("/api/muse-chat/send", { method: "POST", body });
      if (data.item) state.roomItems = state.roomItems.concat(data.item);
      input.value = "";
      autoGrow(input);
      renderRoom({ force: true });
      scrollToBottom();
      if (state.mode === "meeting") {
        toast(`${state.turns}턴 회의를 시작했어요 · 약 ${MEETING_MINUTES[state.turns] || 10}분`);
      } else {
        toast(state.target === "pickle" ? "피클에게 전달했어요 · 다음 확인은 5분 안" : "뮤즈에게 전달했어요 · 1분 안에 답해요");
      }
      syncRoom({ force: true });
    } catch (error) {
      toast(error.message || "보내지 못했어요");
    } finally {
      setBusy(false);
      updateCounts();
    }
  }

  async function sendDesk(event) {
    if (event) event.preventDefault();
    if (state.busy) return;
    const input = $("#deskInput");
    const text = input.value.trim();
    if (!text) {
      input.focus();
      return;
    }

    setBusy(true);
    try {
      const data = await api("/api/muse-chat/send", {
        method: "POST",
        body: { message: text, source: state.target, meeting_turns: 1 },
      });
      state.desk.unshift({
        id: data.item.id,
        target: state.target,
        question: text,
        createdAt: data.item.created_at,
        answer: null,
        acked: false,
      });
      state.desk = state.desk.slice(0, 30);
      saveDesk();
      input.value = "";
      renderDesk();
      updateCounts();
      toast(state.target === "pickle" ? "피클에게 전달했어요 · 5분 안에 확인해요" : "뮤즈에게 전달했어요 · 1분 안에 답해요");
    } catch (error) {
      toast(error.message || "지시를 보내지 못했어요");
    } finally {
      setBusy(false);
    }
  }

  /* ── 이벤트 연결 ───────────────────────────────────────────── */
  function bind() {
    // 탭
    $$(".tab").forEach((button) => {
      button.addEventListener("click", () => switchTab(button.dataset.tab));
    });

    // 로그아웃 · 동기화
    $("#logoutBtn").addEventListener("click", logout);
    $("#syncPill").addEventListener("click", async () => {
      await Promise.all([syncRoom({ force: true }), syncDesk()]);
      setSync("ok");
      toast("최신 상태로 맞췄어요");
    });

    // 정리 · 되돌리기 (화면에만 적용)
    $("#tidyBtn").addEventListener("click", () => {
      state.tidy = !state.tidy;
      store(KEY.tidy, state.tidy ? "1" : "0");
      applyPrefs();
      renderRoom({ force: true });
    });
    $("#undoTidyBtn").addEventListener("click", () => {
      state.tidy = false;
      store(KEY.tidy, "0");
      applyPrefs();
      renderRoom({ force: true });
    });

    // 모드 · 턴 · 대상
    $$(".mode").forEach((button) => {
      button.addEventListener("click", () => {
        state.mode = button.dataset.mode === "meeting" ? "meeting" : "single";
        store(KEY.mode, state.mode);
        applyPrefs();
        $("#roomInput").focus();
      });
    });
    $$("#turnPills .pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        const turns = Number(pill.dataset.turns);
        if (![4, 6, 8].includes(turns)) return;
        state.turns = turns;
        store(KEY.turns, turns);
        applyPrefs();
      });
    });
    $$("[data-target]").forEach((button) => {
      button.addEventListener("click", () => {
        const target = button.dataset.target === "pickle" ? "pickle" : "web";
        state.target = target;
        store(KEY.target, target);
        applyPrefs();
      });
    });

    // 전송
    $("#roomForm").addEventListener("submit", sendRoom);
    $("#deskForm").addEventListener("submit", sendDesk);

    const roomInput = $("#roomInput");
    roomInput.addEventListener("input", () => autoGrow(roomInput));
    roomInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        sendRoom(event);
      }
    });

    const deskInput = $("#deskInput");
    deskInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        sendDesk(event);
      }
    });

    // 탭 복귀 시 즉시 동기화
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && state.session) {
        syncRoom();
        syncDesk();
      }
    });

    // 이미지·스크립트 로딩 실패 대비
    window.addEventListener("online", () => {
      if (state.session) syncRoom({ force: true });
    });

    // 설정 화면 복사
    const copy = $("#copySnippet");
    if (copy) {
      copy.addEventListener("click", async () => {
        const text = $("#setupSnippet").textContent;
        try {
          await navigator.clipboard.writeText(text);
          toast("복사했어요");
        } catch (error) {
          toast("복사가 막혔어요. 길게 눌러 복사해 주세요");
        }
      });
    }

    const retry = $("#retryGoogle");
    if (retry) retry.addEventListener("click", () => window.location.reload());
  }

  /* ── 시작 ──────────────────────────────────────────────────── */
  function boot() {
    bind();
    loadPrefs();
    state.session = loadSession();

    if (!CONFIGURED) {
      showScreen("setup");
      return;
    }

    if (!state.session) {
      showScreen("login");
      initGoogle();
      return;
    }

    showScreen("app");
    enterApp();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
