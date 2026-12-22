# A2UI vs OpenUI

생성형 UI(Generative UI) 프레임워크 [A2UI](https://github.com/a2ui-project/a2ui) 와 [OpenUI](https://github.com/thesysdev/openui) 를 비교하고, 두 프로젝트의 실제 렌더러로 같은 화면을 나란히 스트리밍하는 단일 정적 페이지.

- `index.html` — 개요, 라이브 데모, 구조도, 비교표, 선택 가이드 (빌드 단계 없음)

## 데모

LLM 은 호출하지 않는다. 미리 써 둔 모델 출력(OpenUI Lang, A2UI Express)을 `o200k_base` 토크나이저로 토큰 단위로 잘라 두 렌더러에 같은 속도로 흘려 보낸다.

- OpenUI: `@openuidev/browser-bundle` 의 React `Renderer` 와 기본 채팅 라이브러리가 OpenUI Lang 텍스트를 매 청크 다시 파싱해 그린다.
- A2UI: `@a2ui/agent` 가 Express(또는 Direct JSON)를 와이어 JSON 메시지로 컴파일 · 검증하고, `@a2ui/web_core` 의 `MessageProcessor` 와 `@a2ui/lit` 의 `<a2ui-surface>` 가 그린다. 원래 서버에서 도는 Agent SDK 를 브라우저에서 같이 돌린다.
- 예제 두 개(회의실 예약 폼, 주문 요약 카드)와 후속 응답(A2UI 는 데이터 모델 갱신, OpenUI 는 바뀐 문장만 재전송)을 제공한다. 소스를 고친 뒤 다시 재생할 수 있다.
- 예약 폼의 값을 직접 바꾼 뒤 후속 응답을 보내면 A2UI 는 새 값으로 덮어쓰고, OpenUI 는 직접 고른 값을 유지한다.
- "첫 글자 표시"는 재생을 누른 뒤 미리보기에 글자가 처음 보일 때까지 걸린 시간이다. 두 쪽을 매 프레임 같은 방법으로 확인하고, 글자 없는 빈 상자는 세지 않는다.
- 렌더된 버튼을 누르면 OpenUI `onAction` 이벤트와 A2UI `action` 메시지가 로그에 찍힌다.
- 토큰 수 막대(OpenUI Lang · Express · 와이어 JSON 압축 · 2칸 들여쓰기)와 컴포넌트 목록에서 자동 생성한 시스템 프롬프트 토큰 수를 페이지에서 직접 센다.

의존성은 모두 CDN 에서 받으며 버전을 고정한다. `@a2ui/web_core` 인스턴스가 하나만 로드되도록 esm.sh 의 `?deps=` 로 맞춘다.

| 용도                     | 패키지 · 주소                                                  |
| ------------------------ | -------------------------------------------------------------- |
| OpenUI 렌더러 · 스타일   | `@openuidev/browser-bundle@0.2.4` (jsDelivr)                   |
| A2UI 코어 · 기본 카탈로그 | `@a2ui/web_core@0.17.0` (esm.sh)                               |
| A2UI Lit 렌더러          | `@a2ui/lit@0.17.0` (esm.sh)                                    |
| A2UI Agent SDK           | `@a2ui/agent@0.3.0` (esm.sh)                                   |
| A2UI 마크다운            | `@a2ui/markdown-it@0.2.5` (esm.sh)                             |
| A2UI 기본 카탈로그 JSON  | `https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json` |
| 토크나이저               | `gpt-tokenizer@4.1.2` `o200k_base` (esm.sh)                    |

토크나이저를 못 받으면 글자 수 4개를 1토큰으로 추정하고, 상태 줄에 그렇게 표시한다.

## 로컬에서 보기

ES module 과 CDN 을 쓰므로 파일을 직접 열지 말고 정적 서버로 연다.

```bash
cd test_pages
python3 -m http.server 8000
# http://localhost:8000/a2ui-openui-comparison/
```
