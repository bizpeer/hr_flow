import type { HsCategory, HsEntry, HsSuggestion } from './types.js';

const CLIP_BASE_URL = 'https://unipass.customs.go.kr/clip/index.do';

export const HS_CATALOG: readonly HsEntry[] = [
  // 1. COSMETICS & PERSONAL CARE
  {
    hsCode: '3304.99.1000',
    hs6: '330499',
    chapter: '33',
    heading: '3304',
    category: 'COSMETICS',
    nameKo: '기초화장품용 제품류 (스킨·로션·에센스·크림·세럼)',
    nameEn: 'Basic skin care preparations (toner, lotion, serum, cream)',
    defaultUnit: 'EA',
    keywords: ['화장품', '기초화장품', '스킨', '로션', '크림', '세럼', '에센스', '앰플', '토너', '보습제', 'hebafil', 'cosmetic', 'skincare', 'serum', 'cream', 'lotion', 'ampoule'],
    checkPoint: '일반 기초화장품(3304.99.1000) vs 기능성·기타 미용조제품(3304.99.9000) 성질 구분 확인',
  },
  {
    hsCode: '3304.99.9000',
    hs6: '330499',
    chapter: '33',
    heading: '3304',
    category: 'COSMETICS',
    nameKo: '기타 미용·메이크업 제품류 및 피부관리용 조제품 (스킨부스터 등)',
    nameEn: 'Other beauty or make-up preparations and skin-care preparations',
    defaultUnit: 'VIAL',
    keywords: ['주베룩', '레니스나', '스킨부스터', '콜라겐부스터', '피부관리', '오존', '미용조제품', 'juvelook', 'lenisna', 'skin booster', 'pdlla', 'ozone', 'beauty preparation'],
    checkPoint: '의약품/의료기기 인허가 여부에 따라 3304.99.9000(화장품류) 또는 3004/9018 세번 구분 필요',
  },
  {
    hsCode: '3304.99.2000',
    hs6: '330499',
    chapter: '33',
    heading: '3304',
    category: 'COSMETICS',
    nameKo: '자외선 차단제 (선크림·선스틱·선쿠션)',
    nameEn: 'Sunscreen and sun tan preparations',
    defaultUnit: 'EA',
    keywords: ['선크림', '자외선차단제', '선스틱', '선블록', '선로션', 'spf', 'sunscreen', 'sunblock', 'uv'],
    checkPoint: '주기능이 자외선 차단인 경우 3304.99.2000 분류',
  },
  {
    hsCode: '3304.10.0000',
    hs6: '330410',
    chapter: '33',
    heading: '3304',
    category: 'COSMETICS',
    nameKo: '입술 화장에 사용하는 제품류 (립스틱·립틴트·립밤)',
    nameEn: 'Lip make-up preparations (lipstick, lip tint, lip balm)',
    defaultUnit: 'EA',
    keywords: ['립스틱', '립틴트', '립글로스', '립밤', '입술화장품', 'lipstick', 'lip tint', 'lip balm', 'lip gloss'],
    checkPoint: '입술 전용 색조·보호 화장품은 3304.10.0000 적용',
  },
  {
    hsCode: '3307.90.9000',
    hs6: '330790',
    chapter: '33',
    heading: '3307',
    category: 'COSMETICS',
    nameKo: '시트마스크·부직포 침투 마스크팩 등 기타 조제 향료·화장품류',
    nameEn: 'Nonwoven sheet masks and other perfumery/cosmetic preparations',
    defaultUnit: 'BOX',
    keywords: ['시트마스크', '마스크팩', '부직포팩', '패드', 'sheet mask', 'facial mask', 'mask pack'],
    checkPoint: '부직포에 화장수를 침투시킨 시트마스크(3307.90 또는 3304.99 개정 고시 기준) 관세사 확인 권장',
  },
  {
    hsCode: '3401.30.0000',
    hs6: '340130',
    chapter: '34',
    heading: '3401',
    category: 'COSMETICS',
    nameKo: '피부 세척용 유기계면활성 제품과 조제품 (폼클렌저·액상세안제·필링솔루션)',
    nameEn: 'Organic surface-active products and preparations for washing the skin',
    defaultUnit: 'EA',
    keywords: ['클렌저', '폼클렌저', '바디워시', '세안제', '라라필', '라라폼', '솔루션', '필링', 'lhala', 'peel', 'cleanser', 'facial wash', 'foam', 'solution'],
    checkPoint: '유기계면활성제가 포함된 액상/크림형 피부 세정제는 3401.30.0000 분류',
  },
  {
    hsCode: '3305.10.0000',
    hs6: '330510',
    chapter: '33',
    heading: '3305',
    category: 'COSMETICS',
    nameKo: '두발용 샴푸 (기능성 탈모완화 샴푸 포함)',
    nameEn: 'Shampoos for hair care',
    defaultUnit: 'EA',
    keywords: ['샴푸', '두피샴푸', '헤어샴푸', '탈모샴푸', 'shampoo', 'hair wash'],
    checkPoint: '린스·트리트먼트·컨디셔너는 3305.90.1000/9000으로 별도 분류',
  },

  // 2. FOOTWEAR, APPAREL & ACCESSORIES
  {
    hsCode: '6402.99.2000',
    hs6: '640299',
    chapter: '64',
    heading: '6402',
    category: 'FOOTWEAR_APPAREL',
    nameKo: '바깥 바닥과 갑피가 고무·플라스틱제인 기타 신발 (인조가죽 스니커즈·샌들)',
    nameEn: 'Other footwear with outer soles and uppers of rubber or plastics',
    defaultUnit: 'PR',
    keywords: ['신발', '운동화', '스니커즈', '인조가죽신발', '샌들', '슬리퍼', '발목미만', 'shoes', 'sneakers', 'footwear', 'sandals', 'synthetic shoes'],
    checkPoint: '갑피 면적 50% 이상 재질 기준: 고무·플라스틱(6402) / 천연가죽(6403) / 방직용 섬유(6404)',
  },
  {
    hsCode: '6403.99.4000',
    hs6: '640399',
    chapter: '64',
    heading: '6403',
    category: 'FOOTWEAR_APPAREL',
    nameKo: '천연가죽 갑피의 신발·구두 (바깥 바닥 고무·플라스틱·가죽제)',
    nameEn: 'Footwear with outer soles of rubber/plastics/leather and uppers of leather',
    defaultUnit: 'PR',
    keywords: ['가죽신발', '구두', '정장화', '가죽운동화', '로퍼', '부츠', 'leather shoes', 'dress shoes', 'loafers'],
    checkPoint: '발목을 덮는 가죽 부츠는 6403.91, 발목을 덮지 않는 단화는 6403.99 적용',
  },
  {
    hsCode: '6404.11.0000',
    hs6: '640411',
    chapter: '64',
    heading: '6404',
    category: 'FOOTWEAR_APPAREL',
    nameKo: '방직용 섬유 갑피의 스포츠용 신발·런닝화·테니스화·캔버스화',
    nameEn: 'Sports footwear; tennis shoes, basketball shoes, gym shoes, canvas shoes (textile uppers)',
    defaultUnit: 'PR',
    keywords: ['런닝화', '스포츠화', '캔버스화', '메쉬운동화', '농구화', '테니스화', '신발', 'running shoes', 'sports footwear', 'canvas shoes', 'mesh sneakers'],
    checkPoint: '섬유(메쉬·캔버스) 갑피 스포츠화는 6404.11.0000, 일반 섬유 캐주얼화는 6404.19.0000',
  },
  {
    hsCode: '6109.10.1000',
    hs6: '610910',
    chapter: '61',
    heading: '6109',
    category: 'FOOTWEAR_APPAREL',
    nameKo: '면으로 만든 티셔츠·러닝셔츠 (메리야스 편물·니트)',
    nameEn: 'T-shirts, singlets and other vests, knitted or crocheted, of cotton',
    defaultUnit: 'PCS',
    keywords: ['의류', '티셔츠', '반팔티', '면티', '상의', '니트티', 't-shirt', 'tshirt', 'cotton shirt', 'apparel', 'garment'],
    checkPoint: '편물(니트)은 61류, 직물(우븐)은 62류이며, 면(6109.10) vs 합성섬유(6109.90.3000) 혼용률 확인',
  },
  {
    hsCode: '6110.20.0000',
    hs6: '611020',
    chapter: '61',
    heading: '6110',
    category: 'FOOTWEAR_APPAREL',
    nameKo: '면제 스웨터·풀오버·후드티·카디건 (메리야스 편물)',
    nameEn: 'Jerseys, pullovers, cardigans, sweatshirts and hoodies, knitted, of cotton',
    defaultUnit: 'PCS',
    keywords: ['후드티', '맨투맨', '스웨터', '가디건', '카디건', '니트', '의류', 'hoodie', 'sweatshirt', 'sweater', 'cardigan'],
    checkPoint: '면 혼용률 50% 초과 시 6110.20, 인조섬유 주재질 시 6110.30 적용',
  },
  {
    hsCode: '6203.33.0000',
    hs6: '620333',
    chapter: '62',
    heading: '6203',
    category: 'FOOTWEAR_APPAREL',
    nameKo: '남성용 합성섬유 직물 재킷·블레이저·아우터',
    nameEn: "Men's or boys' jackets and blazers, woven, of synthetic fibres",
    defaultUnit: 'PCS',
    keywords: ['재킷', '자켓', '아우터', '점퍼', '블레이저', '남성의류', '의류', 'jacket', 'blazer', 'outerwear', 'coat'],
    checkPoint: '성별(남성 6203 / 여성 6204) 및 패딩·아노락 여부(6201/6202) 확인',
  },
  {
    hsCode: '6204.43.0000',
    hs6: '620443',
    chapter: '62',
    heading: '6204',
    category: 'FOOTWEAR_APPAREL',
    nameKo: '여성용 합성섬유 직물 드레스·원피스',
    nameEn: "Women's or girls' dresses, woven, of synthetic fibres",
    defaultUnit: 'PCS',
    keywords: ['원피스', '드레스', '여성의류', '스커트', '블라우스', 'dress', 'womenswear', 'one-piece'],
    checkPoint: '여성 직물 원피스는 6204.4X(재질별), 블라우스는 6206 호 적용',
  },
  {
    hsCode: '4202.22.2000',
    hs6: '420222',
    chapter: '42',
    heading: '4202',
    category: 'FOOTWEAR_APPAREL',
    nameKo: '방직용 섬유·합성가죽 외면의 핸드백·숄더백·크로스백',
    nameEn: 'Handbags with outer surface of plastic sheeting or textile materials',
    defaultUnit: 'PCS',
    keywords: ['가방', '핸드백', '숄더백', '에코백', '백팩', '토트백', 'handbag', 'bag', 'tote bag'],
    checkPoint: '외면 재질이 천연가죽이면 4202.21, 백팩/배낭 형태는 4202.92 분류',
  },

  // 3. AUDIO & CONSUMER TECH
  {
    hsCode: '8518.30.9000',
    hs6: '851830',
    chapter: '85',
    heading: '8518',
    category: 'AUDIO_CONSUMER_TECH',
    nameKo: '무선 블루투스 이어폰·헤드폰·헤드셋 (마이크 결합형 TWS 포함)',
    nameEn: 'Wireless Bluetooth earphones, headphones and headsets (including TWS)',
    defaultUnit: 'EA',
    keywords: ['이어폰', '무선이어폰', '블루투스이어폰', '헤드폰', '헤드셋', '이어버드', 'tws', 'earphone', 'earbuds', 'headphone', 'headset', 'bluetooth audio'],
    checkPoint: '무선/마이크 일체형 이어폰·헤드셋은 8518.30.9000 적용',
  },
  {
    hsCode: '8518.22.0000',
    hs6: '851822',
    chapter: '85',
    heading: '8518',
    category: 'AUDIO_CONSUMER_TECH',
    nameKo: '복수형 라우드스피커·블루투스 스피커·사운드바',
    nameEn: 'Multiple loudspeakers mounted in the same enclosure (Bluetooth speakers, soundbars)',
    defaultUnit: 'EA',
    keywords: ['스피커', '블루투스스피커', '사운드바', '오디오스피커', 'speaker', 'soundbar', 'loudspeaker'],
    checkPoint: '단일 인클로저 내 단일 유닛은 8518.21, 복수 유닛은 8518.22 분류',
  },
  {
    hsCode: '8517.13.0000',
    hs6: '851713',
    chapter: '85',
    heading: '8517',
    category: 'AUDIO_CONSUMER_TECH',
    nameKo: '스마트폰 (셀룰러 이동통신 단말기, HS 2022 신설 세번)',
    nameEn: 'Smartphones for cellular networks',
    defaultUnit: 'EA',
    keywords: ['스마트폰', '휴대폰', '모바일폰', '아이폰', '갤럭시', 'smartphone', 'mobile phone', 'cellphone'],
    checkPoint: 'HS 2022 개정부터 스마트폰은 8517.12에서 8517.13.0000으로 전용 분류',
  },
  {
    hsCode: '8517.62.6090',
    hs6: '851762',
    chapter: '85',
    heading: '8517',
    category: 'AUDIO_CONSUMER_TECH',
    nameKo: '스마트워치·웨어러블 무선 송수신 기기',
    nameEn: 'Smartwatches and wearable wireless communication devices',
    defaultUnit: 'EA',
    keywords: ['스마트워치', '웨어러블', '스마트밴드', 'smartwatch', 'wearable'],
    checkPoint: '무선 통신(Bluetooth/LTE) 송수신 기능이 주기능인 스마트워치는 8517.62 분류',
  },

  // 4. ELECTRONIC PARTS, SEMICONDUCTORS & IT
  {
    hsCode: '8542.31.1000',
    hs6: '854231',
    chapter: '85',
    heading: '8542',
    category: 'ELECTRONIC_PARTS_IT',
    nameKo: '프로세서와 컨트롤러 전자집적회로 (CPU·GPU·MCU·AP 칩)',
    nameEn: 'Electronic integrated circuits: Processors and controllers (CPU, MCU, SoC)',
    defaultUnit: 'EA',
    keywords: ['전자부품', '반도체', '프로세서', '집적회로', '마이크로컨트롤러', 'cpu', 'mcu', 'soc', 'ic', 'processor', 'chip', 'amd', 'intel'],
    checkPoint: '단품 IC 칩(8542.31) vs 메인보드·그래픽카드 조립품(8473.30) 형태 확인',
  },
  {
    hsCode: '8542.32.1010',
    hs6: '854232',
    chapter: '85',
    heading: '8542',
    category: 'ELECTRONIC_PARTS_IT',
    nameKo: '메모리 반도체 전자집적회로 (DRAM·NAND 플래시)',
    nameEn: 'Electronic integrated circuits: Memories (DRAM, SRAM, Flash)',
    defaultUnit: 'EA',
    keywords: ['메모리', '디램', '낸드', '플래시메모리', '반도체', '전자부품', 'dram', 'nand', 'memory ic', 'hbm'],
    checkPoint: 'DRAM(8542.32.1010) / 플래시메모리 단품(8542.32.1030) / SSD 완제품(8523.51) 구분',
  },
  {
    hsCode: '8523.51.1000',
    hs6: '852351',
    chapter: '85',
    heading: '8523',
    category: 'ELECTRONIC_PARTS_IT',
    nameKo: '솔리드 스테이트 비휘발성 저장장치 (SSD·USB 메모리·SD카드)',
    nameEn: 'Solid-state non-volatile storage devices (SSD, USB flash drive)',
    defaultUnit: 'EA',
    keywords: ['ssd', 'nvme', '외장ssd', 'usb메모리', '저장장치', '전자부품', 'flash drive'],
    checkPoint: '비휘발성 반도체 저장매체 완제품(SSD 등)은 8523.51 분류',
  },
  {
    hsCode: '8471.30.0000',
    hs6: '847130',
    chapter: '84',
    heading: '8471',
    category: 'ELECTRONIC_PARTS_IT',
    nameKo: '휴대용 자동자료처리기계 (노트북 컴퓨터·태블릿 PC, 중량 10kg 이하)',
    nameEn: 'Portable automatic data processing machines (laptops, tablets, <= 10kg)',
    defaultUnit: 'EA',
    keywords: ['노트북', '랩탑', '태블릿', '컴퓨터', 'laptop', 'notebook pc', 'tablet pc'],
    checkPoint: '데스크톱/미니PC 본체는 8471.50.0000, 컴퓨터 부품·그래픽카드는 8473.30.9000 적용',
  },
  {
    hsCode: '8473.30.9000',
    hs6: '847330',
    chapter: '84',
    heading: '8473',
    category: 'ELECTRONIC_PARTS_IT',
    nameKo: '컴퓨터 부분품 및 부속품 (메인보드·그래픽카드·메모리 모듈)',
    nameEn: 'Parts and accessories of automatic data processing machines (motherboard, GPU card, RAM module)',
    defaultUnit: 'EA',
    keywords: ['그래픽카드', '메인보드', '마더보드', '컴퓨터부품', '램모듈', '전자부품', 'gpu card', 'motherboard', 'pc parts', 'ddr4', 'ddr5'],
    checkPoint: '전원공급장치(SMPS)는 8504.40, 쿨링팬은 8414.59로 개별 특게 세번 우선 적용',
  },
  {
    hsCode: '8534.00.9000',
    hs6: '853400',
    chapter: '85',
    heading: '8534',
    category: 'ELECTRONIC_PARTS_IT',
    nameKo: '인쇄회로기판 (Bare PCB · FPCB)',
    nameEn: 'Printed circuits (Bare PCB, flexible PCB)',
    defaultUnit: 'EA',
    keywords: ['pcb', 'fpcb', '인쇄회로기판', '회로기판', '전자부품', 'printed circuit board'],
    checkPoint: '수동/능동 소자가 실장된 PCBA(조립기판)는 장착될 본체 기기의 부분품 세번 적용',
  },
  {
    hsCode: '8532.24.0000',
    hs6: '853224',
    chapter: '85',
    heading: '8532',
    category: 'ELECTRONIC_PARTS_IT',
    nameKo: '적층 세라믹 유전체 고정식 축전기 (MLCC 콘덴서)',
    nameEn: 'Ceramic dielectric, multilayer fixed capacitors (MLCC)',
    defaultUnit: 'EA',
    keywords: ['mlcc', '콘덴서', '커패시터', '축전기', '적층세라믹', '전자부품', 'capacitor'],
    checkPoint: '단층 세라믹 콘덴서는 8532.23, 알루미늄 전해콘덴서는 8532.22 적용',
  },
  {
    hsCode: '8507.60.0000',
    hs6: '850760',
    chapter: '85',
    heading: '8507',
    category: 'ELECTRONIC_PARTS_IT',
    nameKo: '리튬이온 축전지·배터리팩·보조배터리',
    nameEn: 'Lithium-ion accumulators (battery cells, packs, power banks)',
    defaultUnit: 'EA',
    keywords: ['배터리', '리튬이온배터리', '보조배터리', '이차전지', '배터리팩', '전자부품', 'lithium battery', 'li-ion', 'power bank'],
    checkPoint: '항공·해상 위험물(UN3480/UN3481, MSDS) 선적 서류 병행 준비 필수',
  },

  // 5. HOME & BEAUTY APPLIANCES
  {
    hsCode: '8418.10.1000',
    hs6: '841810',
    chapter: '84',
    heading: '8418',
    category: 'HOME_APPLIANCES',
    nameKo: '가정용 냉장·냉동 겸용 기기 (냉장고·김치냉장고)',
    nameEn: 'Combined refrigerator-freezers, fitted with separate external doors, household type',
    defaultUnit: 'UNIT',
    keywords: ['냉장고', '김치냉장고', '가전기기', '가전제품', '냉동고', 'refrigerator', 'fridge', 'freezer', 'appliance'],
    checkPoint: '용량(200L/400L 초과 여부) 및 상업용 쇼케이스(8418.50) 여부 확인',
  },
  {
    hsCode: '8450.20.0000',
    hs6: '845020',
    chapter: '84',
    heading: '8450',
    category: 'HOME_APPLIANCES',
    nameKo: '세탁기 (건조섬유 중량 10kg 초과 대용량 드럼·전자동 세탁기)',
    nameEn: 'Household or laundry-type washing machines, capacity > 10 kg dry linen',
    defaultUnit: 'UNIT',
    keywords: ['세탁기', '드럼세탁기', '통돌이', '가전기기', '가전제품', 'washing machine', 'washer'],
    checkPoint: '건조용량 10kg 이하는 8450.11~19, 의류건조기 전용은 8451.21/29 적용',
  },
  {
    hsCode: '8508.11.0000',
    hs6: '850811',
    chapter: '85',
    heading: '8508',
    category: 'HOME_APPLIANCES',
    nameKo: '전동기 내장형 가정용 진공청소기·무선청소기·로봇청소기 (출력 1,500W 이하)',
    nameEn: 'Vacuum cleaners with self-contained electric motor (<= 1,500W, cordless/robot)',
    defaultUnit: 'UNIT',
    keywords: ['청소기', '무선청소기', '진공청소기', '로봇청소기', '가전기기', 'vacuum cleaner', 'robot vacuum'],
    checkPoint: '출력 1,500W 이하 및 먼지통 용량 20L 이하 가정용은 8508.11.0000 적용',
  },
  {
    hsCode: '8421.39.9020',
    hs6: '842139',
    chapter: '84',
    heading: '8421',
    category: 'HOME_APPLIANCES',
    nameKo: '가정용 공기청정기 (기체 여과·청정기)',
    nameEn: 'Household air purifiers (filtering or purifying machinery for gases)',
    defaultUnit: 'UNIT',
    keywords: ['공기청정기', '에어퓨리파이어', '가전기기', '집진기', 'air purifier', 'air cleaner'],
    checkPoint: '가정용 실내 공기청정기는 8421.39.9020, 정수기는 8421.21.1000 적용',
  },
  {
    hsCode: '8516.60.2000',
    hs6: '851660',
    chapter: '85',
    heading: '8516',
    category: 'HOME_APPLIANCES',
    nameKo: '전기밥솥·압력밥솥·인덕션·에어프라이어 등 전열 조리기기',
    nameEn: 'Electric rice cookers, induction ranges, ovens and cooking appliances',
    defaultUnit: 'UNIT',
    keywords: ['전기밥솥', '압력밥솥', '인덕션', '에어프라이어', '전기오븐', '가전기기', 'rice cooker', 'air fryer', 'induction'],
    checkPoint: '전기밥솥(8516.60.2000), 전자레인지(8516.50.0000), 커피머신(8516.71.0000) 세분 확인',
  },
  {
    hsCode: '8543.70.2020',
    hs6: '854370',
    chapter: '85',
    heading: '8543',
    category: 'HOME_APPLIANCES',
    nameKo: '가정·에스테틱용 피부미용 전자기기 (라라젯·고주파·갈바닉·LED 마스크)',
    nameEn: 'Electrical beauty appliances for skin care (RF, galvanic, facial jet)',
    defaultUnit: 'UNIT',
    keywords: ['미용기기', '미용전자기기', '피부관리기', '라라젯', '셀플렉스', '갈바닉', '고주파기', 'lhalajet', 'lhala jet', 'cell plexe', 'beauty device'],
    checkPoint: '질병 진단·치료 목적의 의료기기가 아닌 미용 전기기기는 8543.70.2020 분류',
  },

  // 6. MEDICAL & AESTHETIC DEVICES
  {
    hsCode: '3006.10.1020',
    hs6: '300610',
    chapter: '30',
    heading: '3006',
    category: 'MEDICAL_AESTHETIC',
    nameKo: '멸균 외과용 봉합사·리프팅 실 (PDO Thread · Mono · Cog)',
    nameEn: 'Sterile surgical catgut and suture materials (PDO Threads)',
    defaultUnit: 'BOX',
    keywords: ['봉합사', '의료용봉합사', '리프팅실', '피디오실', 'pdo thread', 'mono', 'cog', 'n-fix', 'suture'],
    checkPoint: '멸균 처리된 외과·미용시술용 봉합사는 3006.10.1020 적용',
  },
  {
    hsCode: '9018.32.9000',
    hs6: '901832',
    chapter: '90',
    heading: '9018',
    category: 'MEDICAL_AESTHETIC',
    nameKo: '관상 금속바늘·주사침·캐뉼라·멀티니들',
    nameEn: 'Tubular metal needles, cannulas and needles for sutures/injections',
    defaultUnit: 'BOX',
    keywords: ['주사바늘', '주사침', '캐뉼라', '멀티니들', '니들', 'needle', 'cannula', 'multi-needle', 'syringe needle'],
    checkPoint: '주사기 본체 결합 여부에 따라 9018.31(주사기) vs 9018.32(바늘·캐뉼라) 구분',
  },
  {
    hsCode: '9018.90.8900',
    hs6: '901890',
    chapter: '90',
    heading: '9018',
    category: 'MEDICAL_AESTHETIC',
    nameKo: '기타 내과·외과·피부과용 의료기기 (전동 약물주입기·더마샤인·PRP 키트)',
    nameEn: 'Other medical, surgical or aesthetic instruments and appliances (Dermashine, PRP Kit)',
    defaultUnit: 'UNIT',
    keywords: ['의료기기', '더마샤인', '약물주입기', '필러가이드', 'prp', 'prp kit', 'dermashine', 'medical device', 'injector'],
    checkPoint: '의료기기 수출허가증 보유 품목 여부 및 세부 호(9018.90.8900 / 9018.90.9080) 확인',
  },
  {
    hsCode: '8421.19.1000',
    hs6: '842119',
    chapter: '84',
    heading: '8421',
    category: 'MEDICAL_AESTHETIC',
    nameKo: '의료·이화학 실험용 원심분리기 (Centrifuge)',
    nameEn: 'Centrifuges for medical or laboratory use',
    defaultUnit: 'UNIT',
    keywords: ['원심분리기', '센트리퓨즈', '플레타', 'centrifuge', 'pleta40'],
    checkPoint: '원심분리기 전용 로터·부속품은 8421.91.0000 또는 8421.19 부분품 확인',
  },

  // 7. CONSTRUCTION & HEAVY MACHINERY
  {
    hsCode: '8429.52.1000',
    hs6: '842952',
    chapter: '84',
    heading: '8429',
    category: 'CONSTRUCTION_MACHINERY',
    nameKo: '상부 구조물이 360도 회전하는 자주식 유압 굴착기 (포크레인·미니굴착기)',
    nameEn: 'Self-propelled mechanical shovels and excavators with a 360-degree revolving superstructure',
    defaultUnit: 'UNIT',
    keywords: ['건설장비', '굴착기', '굴삭기', '포크레인', '유압굴착기', '미니굴착기', '중장비', 'excavator', 'digger', 'hydraulic excavator', 'construction equipment'],
    checkPoint: '상부 360도 회전 굴착기는 8429.52.1000, 백호로더 등 비회전식은 8429.59 적용',
  },
  {
    hsCode: '8429.51.1000',
    hs6: '842951',
    chapter: '84',
    heading: '8429',
    category: 'CONSTRUCTION_MACHINERY',
    nameKo: '프론트엔드 셔블로더·휠로더·스키드스티어 로더',
    nameEn: 'Front-end shovel loaders and wheel loaders',
    defaultUnit: 'UNIT',
    keywords: ['휠로더', '로더', '셔블로더', '스키드로더', '건설장비', '중장비', 'wheel loader', 'shovel loader', 'skid steer'],
    checkPoint: '무한궤도식 vs 타이어식 구분 확인 (프론트엔드 로더 공통 8429.51)',
  },
  {
    hsCode: '8429.11.0000',
    hs6: '842911',
    chapter: '84',
    heading: '8429',
    category: 'CONSTRUCTION_MACHINERY',
    nameKo: '무한궤도식 불도저와 앵글도저',
    nameEn: 'Track-laying bulldozers and angledozers',
    defaultUnit: 'UNIT',
    keywords: ['불도저', '도저', '건설장비', '중장비', 'bulldozer', 'track dozer'],
    checkPoint: '무한궤도식(8429.11.0000) vs 차륜식 불도저(8429.19.0000) 구분',
  },
  {
    hsCode: '8427.10.0000',
    hs6: '842710',
    chapter: '84',
    heading: '8427',
    category: 'CONSTRUCTION_MACHINERY',
    nameKo: '전동기 구동 자주식 지게차 (전동 지게차·리치트럭)',
    nameEn: 'Self-propelled fork-lift trucks powered by an electric motor',
    defaultUnit: 'UNIT',
    keywords: ['지게차', '전동지게차', '리치트럭', '물류장비', '건설장비', 'forklift', 'electric forklift'],
    checkPoint: '전동식 지게차는 8427.10.0000, 디젤/LPG 내연기관 자주식 지게차는 8427.20.1000',
  },
  {
    hsCode: '8427.20.1000',
    hs6: '842720',
    chapter: '84',
    heading: '8427',
    category: 'CONSTRUCTION_MACHINERY',
    nameKo: '내연기관 구동 자주식 지게차 (디젤·LPG 지게차)',
    nameEn: 'Other self-propelled fork-lift trucks (diesel / LPG internal combustion)',
    defaultUnit: 'UNIT',
    keywords: ['디젤지게차', '엔진지게차', '지게차', '중장비', '건설장비', 'diesel forklift', 'fork-lift truck'],
    checkPoint: '구동 방식(전동 8427.10 vs 엔진 8427.20) 및 수동 파레트트럭(8427.90) 구분',
  },
  {
    hsCode: '8431.49.9000',
    hs6: '843149',
    chapter: '84',
    heading: '8431',
    category: 'CONSTRUCTION_MACHINERY',
    nameKo: '굴착기·불도저·건설중장비 전용 부분품 (유압브레이커·언더캐리지·링크)',
    nameEn: 'Parts suitable for use solely or principally with construction machinery (8425 to 8430)',
    defaultUnit: 'EA',
    keywords: ['중장비부품', '굴착기부품', '유압브레이커', '건설장비부품', '버킷', '언더캐리지', 'excavator parts', 'hydraulic breaker', 'bucket'],
    checkPoint: '버킷·셔블·그랩 단품은 8431.41.1000, 유압실린더는 8412.21로 특게 세번 우선 검토',
  },
  {
    hsCode: '8479.82.4000',
    hs6: '847982',
    chapter: '84',
    heading: '8479',
    category: 'CONSTRUCTION_MACHINERY',
    nameKo: '산업·실험용 혼합기·교반기·분쇄기 (Vortex 등)',
    nameEn: 'Mixing, kneading, crushing, grinding or stirring machines',
    defaultUnit: 'UNIT',
    keywords: ['볼텍스', '교반기', '혼합기', '믹서기계', '산업기계', 'vortex', 'mixer', 'agitator'],
    checkPoint: '고유 기능을 가진 기타 산업용 기계류(8479 호) 세부 용도 확인',
  },
];

export function normalizeHsDigits(raw: string): string {
  return String(raw || '').replace(/[^0-9]/g, '');
}

export function formatHskCode(raw: string): string {
  const digits = normalizeHsDigits(raw);
  if (digits.length === 10) {
    return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6, 10)}`;
  }
  if (digits.length === 6) {
    return `${digits.slice(0, 4)}.${digits.slice(4, 6)}`;
  }
  return String(raw || '').trim();
}

export function isValidHsCode(raw: string): boolean {
  const digits = normalizeHsDigits(raw);
  if (digits.length !== 6 && digits.length !== 10) return false;
  const chapter = Number(digits.slice(0, 2));
  return chapter >= 1 && chapter <= 97;
}

function tokenize(query: string): string[] {
  return String(query || '')
    .toLowerCase()
    .replace(/[()[\]/,+_*|-]+/g, ' ')
    .split(/\s+/)
    .map(token => token.trim())
    .filter(token => token.length >= 2 || /^[0-9]+$/.test(token));
}

export function searchHsCatalog(
  query: string,
  options: { category?: HsCategory; limit?: number } = {},
): HsSuggestion[] {
  const category = options.category && options.category !== 'ALL' ? options.category : undefined;
  const limit = Math.min(Math.max(options.limit ?? 8, 1), 25);
  const trimmed = String(query || '').trim();
  const digitsQuery = normalizeHsDigits(trimmed);
  const tokens = tokenize(trimmed);
  const fullLower = trimmed.toLowerCase();

  const pool = category ? HS_CATALOG.filter(entry => entry.category === category) : HS_CATALOG;

  if (!trimmed) {
    return pool.slice(0, limit).map(entry => ({
      ...entry,
      score: 50,
      confidence: 'MEDIUM',
      matchedTerms: [],
      clipUrl: CLIP_BASE_URL,
      source: 'LOCAL_HSK_CATALOG',
    }));
  }

  const scored: HsSuggestion[] = [];
  for (const entry of pool) {
    let score = 0;
    const matchedTerms = new Set<string>();
    const entryDigits = normalizeHsDigits(entry.hsCode);
    const nameKoLower = entry.nameKo.toLowerCase();
    const nameEnLower = entry.nameEn.toLowerCase();

    if (digitsQuery.length >= 2 && entryDigits.startsWith(digitsQuery)) {
      score += digitsQuery.length >= 6 ? 120 : 85;
      matchedTerms.add(digitsQuery);
    }

    if (fullLower.length >= 2) {
      for (const kw of entry.keywords) {
        const kwLower = kw.toLowerCase();
        if (fullLower === kwLower) {
          score += 100;
          matchedTerms.add(kw);
        } else if (fullLower.includes(kwLower) || kwLower.includes(fullLower)) {
          score += 55;
          matchedTerms.add(kw);
        }
      }
      if (nameKoLower.includes(fullLower) || nameEnLower.includes(fullLower)) {
        score += 45;
      }
    }

    for (const token of tokens) {
      if (token.length < 2) continue;
      for (const kw of entry.keywords) {
        const kwLower = kw.toLowerCase();
        if (kwLower === token) {
          score += 45;
          matchedTerms.add(kw);
        } else if (kwLower.includes(token) || token.includes(kwLower)) {
          score += 24;
          matchedTerms.add(kw);
        }
      }
      if (nameKoLower.includes(token)) {
        score += 22;
        matchedTerms.add(token);
      }
      if (nameEnLower.includes(token)) {
        score += 18;
        matchedTerms.add(token);
      }
    }

    if (score > 0) {
      const confidence: HsSuggestion['confidence'] =
        score >= 80 ? 'HIGH' : score >= 40 ? 'MEDIUM' : 'REVIEW';
      scored.push({
        ...entry,
        score,
        confidence,
        matchedTerms: [...matchedTerms].slice(0, 6),
        clipUrl: CLIP_BASE_URL,
        source: 'LOCAL_HSK_CATALOG',
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.hsCode.localeCompare(b.hsCode))
    .slice(0, limit);
}

export function lookupHsByCode(rawCode: string): {
  validFormat: boolean;
  formattedCode: string;
  hs6: string;
  chapter: string;
  exactMatch: HsEntry | null;
  relatedHeadingMatches: HsEntry[];
  clipUrl: string;
} {
  const digits = normalizeHsDigits(rawCode);
  const validFormat = isValidHsCode(rawCode);
  const formattedCode = formatHskCode(rawCode);
  const hs6 = digits.slice(0, 6);
  const chapter = digits.slice(0, 2);
  const heading = digits.slice(0, 4);

  const exactMatch =
    HS_CATALOG.find(item => normalizeHsDigits(item.hsCode) === digits) ||
    (digits.length === 6 ? HS_CATALOG.find(item => item.hs6 === digits) ?? null : null);

  const relatedHeadingMatches =
    heading.length === 4 ? HS_CATALOG.filter(item => item.heading === heading).slice(0, 5) : [];

  return {
    validFormat,
    formattedCode,
    hs6,
    chapter,
    exactMatch,
    relatedHeadingMatches,
    clipUrl: CLIP_BASE_URL,
  };
}
