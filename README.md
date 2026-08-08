# Dual Background PNG Generator

배경색에 따라 서로 다른 그림이 보이는 **평범한 투명 PNG 한 장**을 만듭니다.

- 검은 배경 위 → **이미지 A**가 보임
- 흰 배경 위 → **이미지 B**가 보임

특수 뷰어도, 애니메이션 포맷도 아닙니다. 그냥 RGBA PNG 하나입니다.
(디시인사이드 `fakephoto` 글의 클립스튜디오 수작업 과정 —
휘도→투명도 변환 / 흰·검은 레이어 클리핑 / 합성 / 재변환 — 을 픽셀 연산으로 자동화한 것)

전부 브라우저 안에서 처리됩니다. 서버도, API 라우트도, 업로드도 없습니다.
이미지는 브라우저 밖으로 나가지 않습니다.

## 실행

```
npm install
npm run dev        # http://localhost:3000
```

1. **Image A** 업로드 — 검은 배경에서 보일 이미지
2. **Image B** 업로드 — 흰 배경에서 보일 이미지
3. **합성하기** 클릭
4. 검은 배경 / 흰 배경 Preview 확인 후 PNG 다운로드

PNG, JPG/JPEG, WEBP 입력을 지원합니다. 크기가 다르면 A를 기준으로
비율을 유지한 채 center crop + 고품질 리샘플링으로 맞춥니다.
EXIF 회전 정보도 반영하며, 알파가 있는 입력은 흰 배경에 flatten 후 처리합니다.

## 배포

```
npm run build      # out/ 에 순수 정적 사이트 생성
npm start          # out/ 를 로컬에서 서빙
```

`output: "export"` 라서 결과물이 HTML/JS/CSS 뿐입니다. GitHub Pages, S3,
Netlify, Vercel 어디든 그냥 올리면 됩니다. Node 런타임이 필요 없습니다.

테스트:

```
npm test           # node --test (TS 직접 실행, Node 22+)
```

## 원리

알파 합성은 픽셀마다 이렇게 계산됩니다.

```
Displayed = alpha * fg + (1 - alpha) * background
```

배경이 검정(0)일 때와 흰색(1)일 때를 각각 쓰면:

```
A = alpha * fg                  (검은 배경)
B = alpha * fg + (1 - alpha)    (흰 배경)
```

미지수가 `alpha`, `fg` 두 개, 식이 두 개이므로 **정확히 풀립니다.**

```
alpha = 1 + A - B
fg    = A / alpha
```

즉 "반투명하게 겹치기"가 아니라 알파 합성의 **역문제를 직접 푸는 것**이
이 프로그램의 핵심입니다. `lib/dualpng.ts` 의 `solveRgba()` 가 그 부분입니다.

구현상 alpha를 먼저 uint8로 양자화한 뒤, *저장될* alpha 값을 기준으로 fg를
계산합니다. 이렇게 하면 8비트로 쓰는 과정에서 생기는 오차가 round-trip에
누적되지 않습니다.

## 왜 흑백인가

식 `alpha = 1 + A - B` 가 성립하려면 픽셀마다 **A ≤ B**여야 합니다
(그래야 alpha가 0~1 안에 들어옵니다). 그래서 두 이미지를 휘도
(Rec.709: `Y = 0.2126R + 0.7152G + 0.0722B`)로 바꾼 뒤 서로 겹치지 않는
밝기 구간으로 밀어 넣습니다.

- A → `0.00 ~ dark_max` (기본 0.45)
- B → `light_min ~ 1.00` (기본 0.55)

이 조건이 항상 만족되므로 어떤 사진 조합에서도 실패하지 않습니다.
대신 검은 배경에서 보이는 그림은 어두운 쪽 절반, 흰 배경에서 보이는 그림은
밝은 쪽 절반의 명암만 쓰게 되어 원본보다 대비가 낮습니다. 이건 버그가 아니라
이 기법의 원리적 한계입니다.

## 왜 컬러 두 장은 완벽히 못 담는가

RGBA 픽셀 하나가 가진 자유도는 4개(R, G, B, A)입니다. 반면 컬러 이미지
두 장을 완벽히 재현하려면 픽셀당 6개 값(A의 RGB 3개 + B의 RGB 3개)을
만족시켜야 합니다. 4 < 6 이므로 일반적인 두 컬러 이미지에 대해서는
해가 존재하지 않습니다.

채널별로 독립적으로 풀면 자유도는 alpha 1개 + 색 3개 = 4개인데, alpha는
세 채널이 **공유**해야 하므로 여전히 부족합니다. 휘도 한 채널만 목표로
삼으면 픽셀당 조건이 2개(A의 밝기, B의 밝기)라 정확히 풀리고, 그래서
결과가 흑백 기반이 됩니다.

## 브라우저 특유의 주의점

Canvas 2D는 내부적으로 **premultiplied alpha**로 픽셀을 저장합니다. 따라서
`putImageData` 로 넣은 RGB 값을 그대로 다시 읽어내지는 못합니다.

다만 저장되는 값이 `alpha × fg = A`, 즉 검은 배경에서 보일 값 그 자체이고
alpha는 손실 없이 보존되므로 **합성 결과는 정확합니다.** 그래서 UI는
생성된 PNG를 다시 디코딩해서 실제 오차를 측정해 화면에 표시합니다.
정상이라면 uint8 1단계(≈0.004) 이내입니다.

## Advanced Settings

| 옵션 | 의미 |
|---|---|
| **Dark range max** | A가 쓸 밝기 상한 (기본 0.45). 올리면 A가 밝고 선명해지지만 B와 간섭 |
| **Light range min** | B가 쓸 밝기 하한 (기본 0.55). 내리면 B가 어둡고 선명해지지만 A와 간섭 |
| **Contrast A / B** | 0.5 중심 대비. 원본이 밋밋할 때 올림 |
| **Brightness A / B** | 밝기 가감 |
| **Auto contrast** | 1~99 percentile 스트레치. 너무 어둡거나 밝은 원본에 사용 |
| **Reset** | 기본값 복원 |

`Light range min < Dark range max` 로 두면 A ≤ B 가 깨져 두 이미지가
서로 비쳐 보입니다.

결과 아래에는 round-trip 검증 수치(MAE / 최대 오차 / alpha 범위)가 표시됩니다.

## 구조

```
lib/dualpng.ts        픽셀 연산 (DOM 의존 없음 → 테스트에서 그대로 실행)
lib/dualpng.test.mjs  수학 및 round-trip 검증 7건
app/page.tsx          UI + Canvas 글루 (로드/정렬/인코딩/검증)
app/globals.css
app/layout.tsx
next.config.ts        output: "export"
```
