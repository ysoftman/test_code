# Local Coding Model Comparison

Apple M1 Max 32GB 맥에 받아 둔 로컬 LLM(Ollama, mlx-lm)에게 Go · Rust · C++ · Python · JavaScript 코딩 과제를 풀게 해, 답이 나오는 속도와 코드가 테스트를 통과하는 비율을 실측해 추천 순위와 함께 보여 주는 단일 정적 페이지.

- `index.html` — 추천 순위, 속도 · 품질 차트와 표, 과제 목록, 측정 방법, 용어 설명 (빌드 단계 없음)
- `results.json` — `coding-model-bench/run.py aggregate` 가 만든 실측 결과의 사본. 페이지가 `fetch` 해서 렌더링한다

측정 하니스, 과제, 모델 목록, 모델별 결과는 저장소 최상위의 `coding-model-bench/` 에 있다. 측정 방법과 재측정 절차는 `coding-model-bench/README.md` 를 본다.

## 실측 결과 넣기

`coding-model-bench` 에서 `python3 run.py aggregate` 가 `coding-model-bench/results.json` 을 만든다. 두 파일 모두 저장소에 커밋한다.

```bash
cd test_pages/local-coding-model-comparison
# 실측 결과를 그대로 복사한다. 페이지는 수정 없이 새 값을 그린다
cp ../../coding-model-bench/results.json results.json
```

## 페이지 갱신

`results.json` 을 새 값으로 바꾸면 페이지는 수정 없이 새 값을 그린다. 수치, 표, 막대, 산점도는 모두 `results.json` 에서 나온다. `think: true` 항목은 페이지 어디에도 넣지 않는다. `reference: true` 인 기준선은 순위와 모델 · 속도 절에는 넣지 않고, 품질 절과 속도와 품질 절의 표와 차트에 비교 기준으로 함께 그린다(맨 위 줄, 격자의 첫 열, 막대 차트의 세로 점선, 산점도의 가로 점선). 결론 문장, 요약 절의 "기준선과 견준 Gemma 4" 표, 방법 절의 참고 기준선 블록에도 쓴다.

`results.json` 에 없는 것은 `index.html` 에서 직접 고친다.

- 추천 순위와 이유: 아래쪽 스크립트의 `RANKING` 배열. 순위마다 한 묶음으로 모델 `keys`(여럿이면 같은 순위), 한 줄 요약 `label`, 이유 문장을 돌려주는 함수 `why` 를 적는다. 표와 격자의 모델 순서도 이 순서를 따르고, 같은 순위 안에서는 체크 통과율이 높은 순서다. 순위 상수는 `TOP`, `ACCURATE`, `CODER`, `HEAVY`, `MID`, `SMALL` 이다. `RANKING` 에 없는 모델은 표 끝에 순위 없이 나온다
- 과제 중 메모리와 스왑: 같은 스크립트의 `TASK_MEM`. 과제를 이어 푸는 동안의 기록(`coding-model-bench/raw/<key>/<과제>/meta.json` 의 `memory.peak_mem_gb`, `swap_used_mb_before`)은 `results.json` 에 없어서 숫자를 직접 적었다. 순위 이유와 결론은 `v.taskMem` 으로 읽고, 속도 절의 과제 중 메모리 문단과 방법 절의 스왑 문장도 여기서 나온다
- 한 문단 결론: 같은 스크립트의 `VERDICT`. 문장마다 함수 하나인 배열이고, 값이 없어 만들지 못한 문장만 빠지고 나머지 문장은 그대로 이어 붙는다
- `why` 와 `VERDICT` 의 문장은 인자 `v` 로 `results.json` 의 값을 읽는다. `v.check`, `v.passed`, `v.tasks`, `v.lang` 은 체크 통과율, 통과한 과제 수(체크를 모두 통과한 과제), 과제 수, 언어별 값이고, `v.checks` 는 통과한 체크 수, `v.near(a, b)` 는 두 모델의 체크 통과율 차이가 2%p 미만인지, `v.share(slow, fast)` 는 과제당 시간 비율("약 N분의 1", 1.5배 미만이면 그 문장을 뺀다), `v.base.*` 는 기준선 값이다. 수치는 이렇게 읽어 넣고 문장에 숫자를 직접 적지 않는다
- 기준선과 견준 Gemma 4: 같은 스크립트의 `VS_BASE`. `lede` 는 표 위 문단, `rows` 는 모델마다 한 줄(`label`, `level`, `use`, `avoid`)이다. `v` 에 모델 key 대신 `BASE` 를 주면 기준선 값을 읽는다(예: `v.check(BASE)`)
- 기준선이 통과하지 못한 과제와 이유: "기준선과 견준 Gemma 4" 표 아래 설명 문장
- 제외한 모델과 이유: `id="excluded-list"` 목록
- 측정 방법과 한계의 설명 문장. 한계 목록의 생각 모드 시범 측정 문장(6개 모델 × 5과제, 30건 중 24건은 60~90초 제한에서 중단, 2건은 토큰 한도에서 잘림)은 그 결과가 `results.json` 에 없어서 숫자를 직접 적었다

## 로컬에서 보기

`results.json` 을 `fetch` 하므로 파일을 직접 열지 말고 정적 서버로 연다.

```bash
cd test_pages
python3 -m http.server 8000
# http://localhost:8000/local-coding-model-comparison/
```
