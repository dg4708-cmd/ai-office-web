/* 개발용 하네스 스텁 — 실제 서버 없이 화면과 흐름을 확인한다.
   공개 값만 쓰며, 어떤 키도 들어 있지 않다. 실서비스에는 로드되지 않는다. */
(function () {
  "use strict";

  const now = Date.now();
  const at = (minutesAgo) => new Date(now - minutesAgo * 60000).toISOString();
  const send = (body, status) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status: status || 200,
        headers: { "Content-Type": "application/json" },
      })
    );

  // 이미 로그인된 상태로 시작 (24시간 세션)
  sessionStorage.setItem(
    "ai-office.session",
    JSON.stringify({ token: "harness-token", email: "harness@example.com", exp: now + 3600 * 1000 })
  );

  sessionStorage.setItem(
    "ai-office.desk",
    JSON.stringify([
      {
        id: "s1",
        target: "web",
        question: "이번 주 제주 숙소 릴스 소재 3개만 뽑아 줘",
        createdAt: at(26),
        answer: null,
        acked: false,
      },
      {
        id: "s3",
        target: "pickle",
        question: "릴레이 서버 헬스체크 한 번만 돌려 줘",
        createdAt: at(2),
        answer: null,
        acked: false,
      },
    ])
  );

  window.AI_OFFICE_CONFIG = {
    GOOGLE_CLIENT_ID: "harness.apps.googleusercontent.com",
    RELAY_URL: "https://relay.test",
  };

  const meeting = "m1";
  window.__harness = { acks: [], sends: [], feeds: 0, replies: 0 };
  const items = [
    {
      id: "s1",
      message: "이번 주 제주 숙소 릴스 소재 3개만 뽑아 줘",
      source: "web",
      status: "done",
      reply:
        "1) 오션뷰 독채 — 첫 컷을 창문 너머 바다로 열고, 체크인 동선을 3컷에 끊어요.\n2) 숲속 통나무 스테이 — 비 오는 날 감성으로 낮 조명만 써서 촬영.\n3) 시티 호텔 스위트 — 옥상 수영장 컷 하나면 저장률이 붙어요.",
      created_at: at(26),
      replied_at: at(25),
      acked: true,
      meeting_id: null,
      topic: null,
      turn_index: null,
      max_turns: null,
      turns_left: null,
    },
    {
      id: "t1",
      message: "[자동 회의 1/4] 12월 부업 3개 동시에 돌리기\n\n첫 의견을 주세요.",
      source: "agent-room",
      status: "done",
      reply:
        "이번 달은 새 부업을 늘리기보다 이미 돌아가는 3개를 굴리는 게 맞아요. 숙소 릴스 · 전자책 · 매거진 중에서 컷 수가 적은 것부터요.\n첫 주엔 촬영만, 둘째 주엔 편집, 셋째 주엔 발행으로 나누면 겹치지 않아요.\n대신 매일 같은 시간에 한 가지씩만 손대는 규칙을 두는 게 좋아요.",
      created_at: at(18),
      replied_at: at(17),
      acked: true,
      meeting_id: meeting,
      topic: "12월 부업 3개 동시에 돌리기",
      turn_index: 1,
      max_turns: 4,
      turns_left: 3,
    },
    {
      id: "t2",
      message: "[자동 회의 2/4] 12월 부업 3개 동시에 돌리기\n\n직전 답변 · 메타 뮤즈 인용…",
      source: "pickle",
      status: "done",
      reply:
        "실행 순서로 보면 3개를 같은 날 시작하면 반드시 하나가 밀려요. 숙소 릴스는 촬영·편집이 길어서 화·목에 몰아 두고, 전자책은 자투리 시간에, 매거진은 주말 한 번에 묶는 걸 추천해요.\n발행은 제가 예약 걸어 둘 수 있으니 초안만 넘겨 주세요.",
      created_at: at(17),
      replied_at: at(12),
      acked: true,
      meeting_id: meeting,
      topic: "12월 부업 3개 동시에 돌리기",
      turn_index: 2,
      max_turns: 4,
      turns_left: 2,
    },
    {
      id: "t3",
      message: "[자동 회의 3/4] 12월 부업 3개 동시에 돌리기\n\n직전 답변 · 피클AI 인용…",
      source: "agent-room",
      status: "pending",
      reply: null,
      created_at: at(12),
      replied_at: null,
      acked: false,
      meeting_id: meeting,
      topic: "12월 부업 3개 동시에 돌리기",
      turn_index: 3,
      max_turns: 4,
      turns_left: 1,
    },
    {
      id: "s3",
      message: "릴레이 서버 헬스체크 한 번만 돌려 줘",
      source: "pickle",
      status: "pending",
      reply: null,
      created_at: at(2),
      replied_at: null,
      acked: false,
      meeting_id: null,
      topic: null,
      turn_index: null,
      max_turns: null,
      turns_left: null,
    },
  ].map((item) => ({
    ...item,
    reply_speaker: item.source === "pickle" ? "피클AI" : "메타 뮤즈",
  }));

  window.fetch = function (input, init) {
    const url = typeof input === "string" ? input : input.url;
    const path = new URL(url, location.href).pathname;
    const method = (init && init.method) || "GET";

    if (path === "/api/muse-chat/ack") {
      const body = JSON.parse((init && init.body) || "{}");
      window.__harness.acks.push(...(body.ids || (body.id ? [body.id] : [])));
      return send({ ok: true, acked: 1, ids: body.ids || [] });
    }

    if (path === "/api/agent-chat/feed") {
      window.__harness.feeds += 1;
      const pending = items.filter((item) => item.status === "pending").length;
      return send({ ok: true, count: items.length, pending, items: items });
    }

    if (path === "/api/muse-chat/replies") {
      window.__harness.replies += 1;
      const done = items.filter((item) => item.status === "done").slice().reverse();
      return send({ ok: true, count: done.length, items: done });
    }

    if (path === "/api/muse-chat/send" && method === "POST") {
      const body = JSON.parse((init && init.body) || "{}");
      window.__harness.sends.push(body);
      const isMeeting = Number(body.meeting_turns) > 1;
      const created = {
        id: "new-" + Math.random().toString(16).slice(2, 8),
        message: body.message,
        source: isMeeting ? "agent-room" : body.source || "web",
        status: "pending",
        reply: null,
        created_at: new Date().toISOString(),
        replied_at: null,
        acked: false,
        meeting_id: isMeeting ? "m-" + Math.random().toString(16).slice(2, 6) : null,
        topic: isMeeting ? body.message : null,
        turn_index: isMeeting ? 1 : null,
        max_turns: isMeeting ? Number(body.meeting_turns) : null,
        turns_left: isMeeting ? Number(body.meeting_turns) - 1 : null,
      };
      items.push(created);
      return send({ ok: true, item: created }, 201);
    }

    if (path === "/api/auth/google") {
      return send({ ok: true, session_token: "harness-token", email: "harness@example.com", expires_in: 86400 });
    }

    return send({ detail: "harness: unknown path " + path }, 404);
  };
})();
