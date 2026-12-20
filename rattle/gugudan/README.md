# Rattle 구구단

[Rattle](https://github.com/anthropics/rattle) 로 작성한 구구단 예제다. Rattle 은 Rust 와 문법이 거의 같은 언어인데, 타입 시스템만으로 안전함을 보일 수 없는 곳마다 증명을 요구한다.

## 상태

Rattle 문서(`rattle/docs/GUIDE.md`, `REFERENCE.md`)와 저장소의 테스트 예제를 보고 작성했고, 아직 빌드/검증하지 못했다. Rattle 컴파일러는 x86-64 Linux 전용이고, 소스에서 부트스트랩하는 데 12코어 기준 4~6시간과 메모리 32GiB 가 필요하다. 빌드하면 증명이 안 맞는 goal 을 컴파일러가 이름과 함께 출력하므로, `proofs/Lib.antt` 의 goal 이름이나 증명은 그 출력에 맞춰 고쳐야 할 수 있다.

## 파일 구성

| 경로 | 내용 |
| --- | --- |
| `src/main.rt` | 코드와 계약(`requires`, `ensures`) |
| `proofs/Lib.antt` | 증명 (AnTT). 기본 tactic 지정과 곱셈 overflow 증명 |
| `BUILD.bazel` | `rattle_binary` rule. rule 이름이 crate 이름이 된다 |
| `MODULE.bazel` | Rattle 저장소 위치 지정 (`path` 를 clone 위치에 맞게 수정) |
| `.bazelversion` | Rattle 저장소와 같은 Bazel 버전 |

## 빌드와 실행

x86-64 Linux 에서 Rattle 컴파일러를 먼저 빌드해야 한다.

```bash
# Rattle 컴파일러 부트스트랩 (4~6시간)
cd rattle/rattle
(cd ../antt && rustup target add x86_64-unknown-linux-musl)
./bootstrap.sh
```

```bash
# 증명을 검사하면서 빌드하고 실행
cd test_code/rattle/gugudan
bazel run //:gugudan
```

```bash
# 수정한 부분의 증명만 다시 검사 (전체 검증은 위의 일반 빌드로 한다)
bazel run //:gugudan.dev
```

## Rust 와 다른 점

- `dan * n` 은 overflow 를 런타임에 검사하지 않는다. 대신 overflow 가 없다는 증명이 있어야 빌드된다.
- `times` 의 `requires { dan ≤ 9 × n ≤ 9 }` 는 호출하는 쪽이 컴파일 시점에 증명한다. `main` 의 루프 범위를 `2..11` 로 바꾸면 빌드가 실패한다.
- `times` 의 `ensures { result ≡ dan * n }` 는 반환값이 수학적인 곱과 같다는 보장이다. 테스트로 몇 개 값만 확인하는 것이 아니라 `requires` 를 만족하는 모든 입력에 대해 증명된다.
- `#[total]` 은 panic 하지 않고 반드시 끝난다는 뜻이다. `println!` 을 쓰는 `main` 은 `#[unconfined]` 여야 한다.

증명 없이 시작하려면 파일 맨 위에 `#![dialect(Rust)]` 를 쓰거나 확장자를 `.rs` 로 한다. 그러면 Rust 처럼 overflow 와 범위 밖 인덱스가 panic 하고, 대개 계약과 `proofs/` 없이도 메모리 안전성은 증명된다. 이때 증명되는 것은 안전성뿐이라, panic 하거나 끝나지 않거나 틀린 값을 출력할 수는 있다.
