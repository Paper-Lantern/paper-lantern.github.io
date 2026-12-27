---
title: "코딩 에이전트가 폐기된 설계를 자꾸 되살리는 이유 — 그리고 JSON 0장으로 막는 법"
slug: ax-ledger-zero-json-ko
date: 2026-12-27
lang: ko
category: Methods
evidence: Reproducible Bench
alt_slug: ax-ledger-zero-json-decision-lifecycle
alt_lang: en
description: "192개 마크다운·4개 저장소 코퍼스에서 grep은 26개, 단순 BM25는 23개의 폐기 설계 함정에 빠졌다. 기존 ADR 상태와 머리말만 파싱해 카드 0장으로 함정을 0으로 줄인 기록."
tags: [aiagents, contextengineering, mcp, opensource]
---

[harness-maze](/posts/your-agent-rules-are-a-program/)로 비대한 `CLAUDE.md`와 `AGENTS.md`를 덜어 내고 나면, 설계 맥락의 대부분은 상시 프롬프트에서 온디맨드 검색(pull)으로 옮겨 간다.

그러면 훨씬 조용한 버그가 생긴다. 코딩 에이전트가 웹훅·인증·재시도 규칙을 찾을 때 `grep`과 단순 BM25는 폐기된 2024년 결정 문서와 현행 2026년 대체 문서를 똑같은 후보로 취급한다. 심지어 예전 설계가 과거 용어와 더 잘 맞물리는 경우가 많아, 에이전트가 몇 달 전에 지운 구조를 태연하게 다시 구현한다.

별도 DB와 LLM 추출 파이프라인을 올리는 메모리 계층이나 로컬 임베딩 검색 도구도 있지만, 그보다 훨씬 작은 선에서 어디까지 되는지 실측해 보고 싶었다. **외부 의존성 0개, Git으로 리뷰 가능한 평문 파일, 시작할 때 JSON 개념 카드 0장.**

그 결과가 MIT 라이선스 Node.js 18+ CLI 겸 읽기 전용 MCP 서버인 [ax-ledger](https://github.com/Paper-Lantern/ax-ledger)(`ax`)다.

## `ax-ledger`가 하는 일

- **Zero-JSON 결정 생애주기와 부활 방지:** 기존 마크다운의 MADR/Nygard 다중 행 `## Status` 절과 YAML 머리말(`status: deprecated`, `replaced_by`, `aliases`, `keywords`)을 그대로 읽는다. 일반 검색(`search`/`찾기`)에서는 폐기된 설계를 가리고 대체 문서를 자동으로 함께 제시하며, 직접 조회(`lookup`/`개념`)와 브리핑(`brief`/`브리핑`)에서는 대체 경고를 표시한다.
- **완전 인프로세스 멀티레포 연합:** `ontology/ax.json`의 `peers` 한 줄로 형제 저장소를 묶고 `hub: true`로 순환 방지 2-hop 탐색을 수행한다. 임의 셸 명령 실행(`search.cmd`/`search.env`)은 거부하며, 호출자가 `kinds`를 생략해도 소유자 측 `private_kinds`·`export_kinds`가 `limit` 적용 전에 비공개 문서를 차단한다. 모든 교차 저장소 결과에는 호출자 기준 검증된 `openPath`가 붙는다.
- **단어 경계 `grep` 대비 내장 `eval`:** 실제 질의 집합으로 `R@1`, `R@3`, `R@5`, `MRR`, 폐기 함정 수(`Traps`)를 측정하고 `--baseline` + `--fail-on-regression`으로 CI 회귀를 막는다.
- **무의존성 인터페이스:** CLI(`ax-ledger`/`ax`, 영어·한국어 별칭), stdio MCP 서버(`ax mcp`, `readOnlyHint: true`), SARIF 2.1.0 지원 GitHub Action, 무-CDN 단일 HTML 탐색 지도(`ax map`).

교차 파일 별칭이나 평문 폐기 문서처럼 추가 비용을 정당화하는 지점에만 JSON 개념 카드를 얹을 수 있다. 다만 폐기 부활 방지를 쓰기 위해 카드를 먼저 만들 필요는 없다.

## 재현 가능한 벤치마크 (계층별 절제 실험)

모든 벤치마크는 네트워크 없이 결정론적으로 재현된다. zero-config와 단순 BM25 기준선은 `ontology/ax.json`을 완전히 우회해 수동 가중치가 섞이지 않도록 측정했다.

### 소형 예제 — `examples/acme-workspace` (저장소 3개, 로컬 28 + 연합 4문항)

| 방식 | R@1 | R@3 | R@5 | MRR | 함정(Traps) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `grep` 기준선 (문서, 단어 경계) | 0.607 | 0.714 | 0.714 | 0.661 | 10 |
| BM25 단독 (카드 0장, 생애주기 없음) | 0.5 | 0.714 | 0.714 | 0.605 | 8 |
| `ax` zero-config (카드 0장, 생애주기 ON) | 0.786 | 0.786 | 0.786 | 0.786 | 0 |
| `ax` + 카드 (동의어 없음, 생애주기 ON) | 0.964 | 1 | 1 | 0.982 | 0 |
| `ax` + 카드 + 클리크 동의어 (생애주기 ON) | 0.964 | 1 | 1 | 0.982 | 0 |
| **`ax` (전체, 절·파일 단위)** | **0.964** | **1** | **1** | **0.982** | **0** |

- **교차 저장소 연합 (4문항):** `R@1 = 1`, `R@3 = 1`, `MRR = 1`, 실존 `openPath` `33 / 33`, 프라이버시 유출 `0`.
- **컨텍스트 비용:** 상시 `AGENTS.md`/`CLAUDE.md` `143 tok`, `ax brief --with-peers` 1회 `451 tok` (코퍼스 참고 총량 `1660 tok`).

### 대규모 예제 — Forgemesh (저장소 4개, 마크다운 192개, 로컬 54 + 연합 6문항)

허브 1개와 위성 3개 저장소, 마크다운 192개, 개념 카드 47장, 색인 항목 543개(저장소당 평균 `~136`개):

| 방식 | R@1 | R@3 | R@5 | MRR | 함정(Traps) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `grep` 기준선 (문서, 단어 경계) | 0.667 | 0.889 | 0.944 | 0.773 | 26 |
| BM25 단독 (카드 0장, 생애주기 없음) | 0.481 | 0.852 | 0.944 | 0.657 | 23 |
| **`ax` zero-config (카드 0장, 생애주기 ON)** | **1** | **1** | **1** | **1** | **0** |
| `ax` + 카드 (동의어 없음, 생애주기 ON) | 0.981 | 1 | 1 | 0.991 | 0 |
| `ax` + 카드 + 클리크 동의어 (생애주기 ON) | 0.907 | 1 | 1 | 0.954 | 0 |
| `ax` (전체, 절·파일 단위) | 0.944 | 1 | 1 | 0.972 | 0 |

- **교차 저장소 연합 (6문항):** `R@1 = 1`, `R@3 = 1`, `MRR = 1`, 실존 `openPath` `59 / 59`, 프라이버시 유출 `0`.
- **지연 · 크기 (환경에 따라 달라지는 실측 시간):** 콜드 색인(4개 저장소) `103 ms`, 캐시 로드 `14.5 ms`, 저장소별 질의 p50/p95 `29.08 ms / 37.47 ms`, `ax brief --with-peers` `223 ms` (`135 tok` vs 상시 지침 `164 tok`, 코퍼스 참고 총량 `82,195 tok`).

## 절제 실험이 실제로 보여 준 것 (카드가 손해 본 경우까지)

가장 쓸모 있었던 결과는 최고 점수가 아니라 어떤 계층이 실제로 값을 하고 어떤 계층이 역효과를 냈는지였다.

1. **zero-config 생애주기 파싱이 대부분의 일을 했다.** Forgemesh에서 JSON 카드 0장으로 기존 ADR 상태와 머리말만 파싱해도 `grep` 함정 `26`개(단순 BM25 함정 `23`개)를 전부 없애고 `R@1 = 1`(`R@3 = 1`)을 기록했다.
2. **개념 카드는 실제 용어 공백이 있을 때만 이득이다.** `acme-workspace`의 한영 별칭 질의에서는 카드가 `R@1`을 `0.786`에서 `0.964`로 끌어올렸다. 반면 Forgemesh에서는 카드 3장(`sp04`, `sm04`, `sm08`)이 대상 ADR보다 높은 순위를 차지해 `R@1`이 `1`에서 `0.944`로 내려갔다.
3. **클리크 동의어는 정밀도를 떨어뜨린다.** 묶음 전체를 양방향으로 확장하면 Forgemesh `R@1`이 `0.907`로 떨어졌고, 단방향 확장(`keywords -> aliases`)만 허용했을 때 `0.944`를 유지했다.

`ax init`이 폐기된 ADR을 활성 카드로 자동 생성하지 않고 생애주기 점검 결과만 출력하는 이유, 그리고 `ax eval --fail-on-regression`을 내장한 이유가 여기에 있다.

## 솔직한 한계와 다른 도구가 맞는 경우

`ax-ledger`는 의도적으로 작다(Node.js 18+ 표준 모듈만 사용, 테스트 `38/38` 통과, 파일 `22`개 / `~71 KB` 타르볼).

- 소스 코드의 정규식·식별자 검색에는 **`rg`**가 낫다.
- 비정형 메모에서 로컬 벡터·시맨틱 재정렬이 필요하면 **`qmd`**(SQLite FTS5 + 로컬 GGUF)가 더 맞다.
- 대화에서 사실을 자동 추출하거나 이시점(bi-temporal) 이벤트 그래프를 쌓으려면 **Zep/Graphiti**나 **Letta** 같은 메모리 계층이 다른 문제를 푼다.
- 소스 심볼 간 AST 호출 그래프가 필요하면 **GitNexus** 같은 도구를 쓰는 편이 맞다.

`ax-ledger`는 설계 결정을 이미 Git의 마크다운·ADR로 관리하면서 DB나 LLM 호출 없이 결정론적 부활 방지, 소유자 측 경계가 있는 형제 저장소 연합, 실측 가능한 검색 품질 관리를 원하는 팀에 맞는다.

## 지금 바로 써 보기 (npm 레지스트리 없이 가능)

브라우저에서 `acme-workspace` 결과를 바로 눌러 볼 수 있는 [인터랙티브 지도 데모](/ax-ledger/)(단일 HTML, 무-CDN)를 먼저 열어 볼 수 있다.

로컬 저장소에서 설정 파일 없이 바로 실행할 수도 있다(임시 캐시는 저장소 밖에 둔다).

```bash
# GitHub Release 타르볼로 범용 전역 설치 (npm 10/11/12+ 공통)
curl -fsSLO https://github.com/Paper-Lantern/ax-ledger/releases/download/v0.1.1/ax-ledger-0.1.1.tgz && npm i -g ./ax-ledger-0.1.1.tgz
ax-ledger --root . 브리핑 "웹훅 재시도"
ax-ledger --root . 지도 --out ax-map.html

# 설치 없는 단발 실행 (npm 10/11에서는 --allow-remote=root / --allow-git=root 생략 가능)
npx --yes --allow-remote=root https://github.com/Paper-Lantern/ax-ledger/releases/download/v0.1.1/ax-ledger-0.1.1.tgz --root . 찾기 "인증"
npx --yes --allow-git=root github:Paper-Lantern/ax-ledger#v0.1.1 --root . 찾기 "인증"
```

소스와 재현 벤치마크는 [GitHub](https://github.com/Paper-Lantern/ax-ledger)에 있다. 상시 지침의 비대함과 모순은 [harness-maze](https://github.com/Paper-Lantern/harness-maze)로, pull 기반 결정 검색과 폐기 부활 방지는 `ax-ledger`로 나눠 측정하면 된다.
