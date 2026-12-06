# Explainers

기술 개념을 단계별 애니메이션으로 설명하는 페이지 모음이다. 영상 파일이 아니라 브라우저에서 바로 재생한다. 빌드 없는 정적 페이지(vanilla ES module)이고, GitHub Pages 배포 시 디렉터리를 그대로 복사한다. README.md 와 이름이 `_` 로 시작하는 파일 · 디렉터리는 배포하지 않는다.

## 편

| 디렉터리       | 제목                         |
| -------------- | ---------------------------- |
| `cnn/`         | Convolutional Neural Network |
| `transformer/` | Transformer                  |
| `rag/`         | RAG                          |
| `quicksort/`   | QuickSort                    |
| `ebpf/`        | eBPF                         |
| `kubernetes/`  | Kubernetes                   |

`kit/` 는 모든 편이 함께 쓰는 디자인 설정 · 플레이어 · 스테이지 작성 도구다. 새 편을 만들 때는 [`kit/README.md`](kit/README.md) 를 본다.

## 사용 기술

- 글꼴 [Fira Code](https://github.com/tonsky/FiraCode): Google Fonts 에서 받는다.
- 한글 글꼴 [D2Coding](https://github.com/naver/d2-coding-font): 기기에 설치돼 있으면 쓰고, 없으면 [나눔고딕코딩](https://github.com/naver/nanumfont)(Nanum Gothic Coding)을 Google Fonts 에서 받는다.
- 외부 JS 라이브러리는 쓰지 않는다.
- 참고: 화면을 시간 t 의 함수로 그리는 방식은 코드로 영상을 만드는 [Remotion](https://github.com/remotion-dev/remotion), [HyperFrames](https://github.com/heygen-com/hyperframes) 와 같다.

## 확인 (로컬)

ES module 이라 파일로 직접 열면 동작하지 않는다. `test_pages` 를 루트로 정적 서버를 띄운다.

```bash
cd test_pages
bunx serve .    # http://localhost:3000/explainers/
```

편 주소에 `?t=<초>` 를 붙이면 그 시각에서 멈춘 채로 시작한다.
