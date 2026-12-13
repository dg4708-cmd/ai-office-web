# AI 비서실 대시보드 (ai-office-web)

피클 AI · 메타 뮤즈가 함께 쓰는 웹 대시보드. GitHub Pages에 그대로 올라가는 정적 페이지입니다.
(빌드 없음 · 의존성 없음 · 프런트엔드에 비밀값 없음)

- **로그인 게이트**: Google Identity Services → 서버에서 ID 토큰 검증 → 24시간 세션 토큰.
  토큰은 `sessionStorage`에만 두고, 서버가 `401`을 주면 곧바로 로그아웃 화면으로 돌아갑니다.
- **비서실 지시 탭**: 대상(뮤즈/피클) 선택 → 1회 질문 → 25초마다 답변 폴링, 화면에 띄우는 즉시 `ack`.
- **에이전트 채팅방 탭**: 28초마다 피드 동기화, 말풍선 대화, 4·6·8턴 자동 회의.
- **3인 구분**: 나 = 오른쪽 노랑(`#FEE500`) · 피클AI = 왼쪽 민트 · 메타 뮤즈 = 왼쪽 연보라.
- 2턴 이후 중계문은 가운데 한 줄 배지(`🤝 회의 2/4 · 피클AI에게 전달 중`)로 접습니다. 펼치기 없음.
- `🧹 정리` / `↩︎ 되돌리기`는 화면에만 적용되고 서버 기록은 건드리지 않습니다.

## 배포 (중요 — Pages는 gh-pages 브랜치에서 배포됩니다)

이 저장소의 Pages 설정은 저장소를 만든 직후 자동으로 잡혔고, 배포 브랜치가 **`gh-pages`** 입니다.
그래서 `main`에만 커밋하면 사이트가 바뀌지 않습니다. 커밋 후에는:

```bash
chmod +x deploy.sh && ./deploy.sh
# = git push origin main && git push origin main:gh-pages
```

GitHub 저장소 → Settings → Pages → Source를 `main` / `/ (root)`로 바꾸면 이 동기화가 필요 없어집니다
(관리자 권한이 필요한 설정이라 Pickle의 GitHub 연결로는 바꿀 수 없습니다).

## 설정 (값 2개)

`config.js`의 두 값만 채우면 됩니다. **공개 값만** 넣습니다.

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "1234567890-xxxx.apps.googleusercontent.com",
  RELAY_URL: "https://ai-office-relay.onrender.com",
};
```

1. Google Cloud → API 및 서비스 → **OAuth 동의 화면**(외부, 테스트 사용자에 본인 이메일) → **사용자 인증 정보**
   → OAuth 클라이언트 ID 만들기 → 애플리케이션 유형 **웹 애플리케이션**.
2. **승인된 JavaScript 원본**에 `https://dg4708-cmd.github.io` 를 넣습니다(경로 없이 오리진만).
3. 릴레이 서버(Render) 환경변수에도 같은 `GOOGLE_CLIENT_ID`와 `ALLOWED_EMAILS`를 넣습니다.
4. `config.js` 커밋 → Pages가 1분 안에 다시 배포합니다.

`RELAY_SHARED_KEY` 같은 비밀값은 절대 이 저장소에 넣지 마세요. 서버 환경변수에만 둡니다.

## 배포

```bash
git add -A && git commit -m "config: fill values" && git push
```

GitHub 저장소 → Settings → Pages → Source `Deploy from a branch` → `main` / `/ (root)`.
라이브 주소: `https://dg4708-cmd.github.io/ai-office-web/`

## 개발용 하네스

`dev/harness.html`은 가짜 백엔드로 화면을 확인하는 파일입니다(공개 값만, 실제 키 없음).
`python3 dev/build_harness.py`로 `index.html`에서 다시 만들 수 있습니다.
실서비스에는 쓰이지 않으며, 링크도 걸려 있지 않습니다.

## 파일

| 파일 | 역할 |
| --- | --- |
| `index.html` | 화면 구조(로그인 · 설정 · 탭 2개) |
| `styles.css` | 모바일 우선 스타일(390px 기준 확인) |
| `app.js` | 로그인 게이트 · 폴링 · 렌더링 · 회의 토글 |
| `config.js` | 공개 설정 2개 |
| `favicon.svg` | 앱 아이콘 |
