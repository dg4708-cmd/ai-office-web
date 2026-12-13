#!/bin/sh
# GitHub Pages는 이 저장소의 gh-pages 브랜치에서 배포됩니다.
# main에 커밋한 뒤 이 스크립트를 실행하면 1분 안에 사이트에 반영됩니다.
set -e
git push origin main
git push origin main:gh-pages
echo "배포 요청 완료 → https://dg4708-cmd.github.io/ai-office-web/"
