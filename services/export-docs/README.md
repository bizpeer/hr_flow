# `@hr-flow/export-docs-service` — 수출서류(Offer · PI · CI · PL) 자동화 독립 웹서비스

기존 `hr-flow` 운영 코드(`client/`, `functions/`, `firestore.rules`)를 전혀 수정하지 않고 독립 구동되는 수출서류 자동화 웹서비스입니다.

## 주요 기능
1. **다산업군 HSK 10단위 검색 및 상품명 기반 자동 추천 (`GET /api/hs/search`, `GET /api/hs/code/:code`)**
   - 화장품·뷰티, 신발·의류·잡화, 무선이어폰·음향·스마트기기, 전자부품·반도체·IT, 가전기기, 의료·에스테틱 기기, 건설장비·산업기계 전반의 HSK 10단위 추천 및 세번 분기 체크포인트·관세청 CLIP 연결 제공.
2. **회사별(`companyId`) ERP 재고자산 연계 HS Code 매핑 (`POST /api/erp/items/suggest-hs`, `PUT /api/companies/:companyId/erp-mappings`)**
   - `hr-flow` 재고관리 ERP의 품목 목록을 전달받아 후보 HSK 코드를 일괄 추천하고, 회사별로 확정된 수출품명·단가·포장규격을 격리 저장.
3. **인장(Stamp)·서명(Signature) 등록 및 `XTO_Export_자동화` Excel · A4 PDF 양방향 자동화**
   - `PUT /api/companies/:companyId/branding`: PNG/JPEG 매직 바이트 검증 및 `mm` 실제 크기(`PrintScaling: None`) 설정
   - `POST /api/xlsx/parse`: 기존 `XTO_Export_자동화_ver1.1.xlsx` 업로드 → 표준 JSON 변환 + 인장·서명 자동 추출
   - `POST /api/documents/xlsx`: 7개 시트(`00_MASTER_DB` ~ `06_SHIPPING_SUMMARY`) 수식·검증식·인장/서명 포함 `.xlsx` 생성
   - `POST /api/documents/pdf`: `OFFER`, `PI`, `CI`, `PL`, `ALL`(4종 통합 세트) A4 세로 PDF 즉시 생성

## 실행 및 검증 명령어
```bash
cd services/export-docs
npm run build
npm run typecheck
npm run lint
npm test
npm start
# 브라우저 접속: http://127.0.0.1:4310
```
