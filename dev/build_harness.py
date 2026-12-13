#!/usr/bin/env python3
"""index.html에서 개발용 하네스(dev/harness.html)를 만든다.

하네스는 가짜 백엔드로 화면·흐름을 확인하는 파일이다. 실서비스와 무관하며,
루트 index.html을 고치면 이 스크립트를 다시 돌려 맞춘다.
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
OUT = ROOT / "dev" / "harness.html"


def main() -> None:
    html = INDEX.read_text(encoding="utf-8")

    html = html.replace(
        '<script src="https://accounts.google.com/gsi/client" async defer></script>',
        "<!-- dev harness: Google 스크립트 생략 -->",
    )
    html = html.replace('href="styles.css"', 'href="../styles.css"')
    html = html.replace('href="favicon.svg"', 'href="../favicon.svg"')
    html = html.replace(
        '<script src="config.js"></script>\n<script src="app.js"></script>',
        '<script src="stub.js"></script>\n<script src="../app.js"></script>',
    )
    html = html.replace("<title>AI 비서실 · 피클 × 메타 뮤즈</title>", "<title>[DEV] AI 비서실 하네스</title>")

    if "../app.js" not in html or "stub.js" not in html:
        raise SystemExit("index.html 구조가 바뀌었습니다. build_harness.py의 치환 규칙을 확인하세요.")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
