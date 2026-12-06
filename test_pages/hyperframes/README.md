# hyperframes

[HyperFrames](https://github.com/heygen-com/hyperframes) (HTML → 영상 렌더링 프레임워크) 소개 · 데모 페이지.

## 파일

- `index.html` · `app.js` — 소개 페이지. 플레이어 · 타임라인 · 소스 편집 · 결정적 렌더 시뮬레이션
- `composition/index.html` — 직접 작성한 8초 컴포지션 (inline 중첩 컴포지션 5개)
- `render.mp4` — 위 컴포지션을 `hyperframes render` 로 렌더한 뒤 1280×720 으로 다시 인코딩한 결과

## 로컬 테스트

`test_pages` 폴더에서 정적 서버를 띄우고 `/hyperframes/` 를 연다. 페이지가 공용 스타일시트 `../common/doc.css` 를 쓰므로 `hyperframes/` 안이 아니라 한 단계 위에서 실행한다.

```bash
cd test_pages
bunx serve .
# http://localhost:3000/hyperframes/
```

## 메모

- 플레이어(`@hyperframes/player@0.10.15`)에는 컴포지션을 `srcdoc` 으로 넘긴다. `src` 로 주면 런타임이 주입되지 않아 중첩 컴포지션 timeline 이 seek 되지 않았다.
- 다시 렌더: `composition/` 을 빈 폴더에 복사한 뒤 `npx hyperframes lint` → `npx hyperframes render -o final.mp4`, 그다음 `ffmpeg -i final.mp4 -vf scale=1280:720 -c:v libx264 -crf 24 -an -movflags +faststart render.mp4`
