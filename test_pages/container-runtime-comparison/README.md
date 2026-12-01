# Container Runtime Comparison

Docker Desktop · Podman · Colima · Kiri 의 지원 환경, 만든 언어, 라이선스, 구조, 기능 비교와 이 머신에서 실측한 리소스 · 성능 결과를 보여 주는 단일 정적 페이지.

- `index.html` — 비교표, 구조도, 실측 차트, 공개 벤치마크, 도구별 카드, 선택 가이드 (빌드 단계 없음)
- `results.json` — `bench.sh` 가 만든 실측 결과. 페이지가 `fetch` 해서 렌더링한다
- `bench.sh` — 실행 중인 엔진의 Docker API 소켓에 같은 docker CLI 로 명령을 보내 측정하는 스크립트

Docker Desktop 은 측정 시점에 설치돼 있지 않아 실측 대상이 아니다 (비교표와 Kiri 저장소의 공개 벤치마크 표에만 있다). 설치돼 있으면 `~/.docker/run/docker.sock` 으로 자동 포함된다.

## 측정 항목

- `docker run --rm alpine:3 true`, `docker exec` 지연 (hyperfine, 기본 20회)
- Engine API `/_ping` 왕복 (curl `time_total`, 100회)
- `docker build` 3 레이어 `--no-cache` (5회)
- 바인드 마운트 쓰기 · 읽기 처리량 (busybox `dd`, 256MiB, 3회 중앙값)
- 바인드 마운트에 작은 파일 5000개 생성 (busybox `time`, 3회 중앙값)
- VM 프로세스(Virtualization framework)와 엔진 호스트 프로세스의 `footprint` 메모리, `top` CPU

리소스는 벤치 부하가 섞이지 않도록 각 엔진 측정을 시작하기 전에 찍는다. 그래도 측정 시점에 엔진 안에서 돌던 워크로드(k3s 등)는 포함된다.

## 재측정

`docker` CLI, `hyperfine`, `jq`, `curl`, `rg` 가 필요하다 (macOS 의 `footprint`, `lsof`, `top` 사용). VM 프로세스는 각 엔진의 디스크 이미지를 연 프로세스로 찾는다. 측정할 엔진을 먼저 켜 둔다. 스크립트는 엔진을 켜거나 끄지 않고, 응답하지 않는 엔진은 건너뛴다.

```bash
podman machine start
colima start
kiri start
./bench.sh
```

반복 횟수와 파일 크기는 환경변수로 바꾼다.

```bash
RUNS=50 PINGS=200 REPS=5 FILE_MB=512 SMALL_FILES=10000 ./bench.sh
```

결과는 `results.json` 에 덮어쓰이고 (`OUT=` 으로 경로 변경), 페이지는 수정 없이 새 값을 그린다.

공정하게 비교하려면 각 엔진의 VM 할당(CPU · 메모리)을 맞추고 다른 워크로드를 멈춘 뒤 잰다.

## 로컬에서 보기

`results.json` 을 `fetch` 하므로 파일을 직접 열지 말고 정적 서버로 연다.

```bash
cd test_pages
python3 -m http.server 8000
# http://localhost:8000/container-runtime-comparison/
```
