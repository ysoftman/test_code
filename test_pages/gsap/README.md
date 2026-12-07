# gsap

[GSAP](https://github.com/greensock/GSAP) (GreenSock Animation Platform) 3.15.1 소개 · 데모 페이지.

## 파일

- `index.html` — 소개 페이지 마크업 · 스타일. gsap 코어와 플러그인 16개를 jsDelivr CDN 의 UMD 파일(`dist/*.min.js`)로 불러온다
- `app.js` — 데모 로직
  - 01 데모 카드 20개: 카드마다 `gsap.context(fn, stage)` 로 실행하고, 화면의 코드는 `run` 함수 본문을 그대로 보여 준다
  - 02 timeline position 파라미터 편집기 · 03 ease 그래프와 `easeReverse`(3.15 신규) 비교 · 04 pin · scrub · snap · containerAnimation · 06 파일 크기 표

## 로컬 테스트

`test_pages` 폴더에서 정적 서버를 띄우고 `/gsap/` 를 연다. 페이지가 공용 스타일시트 `../common/doc.css` 를 쓰므로 `gsap/` 안이 아니라 한 단계 위에서 실행한다.

```bash
cd test_pages
bunx serve .
# http://localhost:3000/gsap/
```

## 메모

- 06 의 크기는 `gsap@3.15.1` npm 패키지의 `dist/*.min.js` 를 `gzip -9` 로 잰 값이다.
- npm 에 `4.0.0-beta.*` 태그가 있지만, 베타 README 가 공식 발표 전까지 데모 · 스크린샷 · 글 공개를 삼가 달라고 요청해서 다루지 않았다. 4.0 이 정식 출시되면 버전을 올리고 다시 확인한다.
- 움직임 줄이기(`prefers-reduced-motion: reduce`)가 켜져 있으면 데모를 자동 재생하지 않는다.
