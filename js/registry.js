import { uiText, english } from './lang.js';
// 도구 목록. 여기에 한 줄을 더하면 홈 화면과 검색에 나타납니다.
//  id     주소(#/id)             mod    js/tools/<mod>.js (없으면 id 와 같음)
//  cat    분류                   preset 같은 모듈을 다른 초기값으로 열 때
//  kw     검색어(공백으로 구분)  href   바깥 페이지로 바로 가는 도구

export const SITE = {
  name: uiText('내 마음대로 PDF'),
  tagline: uiText('한글·PDF·이미지 작업실'),
};

export const CATEGORIES = [
  { id: 'organize', title: uiText('정리'), desc: uiText('합치고, 나누고, 순서를 바꿉니다'), hue: 'blue' },
  { id: 'edit', title: uiText('편집'), desc: uiText('글자·서명·쪽 번호·워터마크를 넣습니다'), hue: 'violet' },
  { id: 'security', title: uiText('보안·개인정보'), desc: uiText('암호를 걸고, 개인정보를 가립니다'), hue: 'rose' },
  { id: 'optimize', title: uiText('최적화·복구'), desc: uiText('용량을 줄이고, 글자를 인식합니다'), hue: 'teal' },
  { id: 'hangul', title: uiText('한글'), desc: uiText('한글 문서를 열고 만들고 변환합니다'), hue: 'amber' },
  { id: 'to-pdf', title: uiText('PDF로 변환'), desc: uiText('이미지·한글·문서를 PDF로'), hue: 'amber' },
  { id: 'from-pdf', title: uiText('PDF에서 변환'), desc: uiText('PDF를 이미지·PPT·Word·Excel로'), hue: 'green' },
  { id: 'image', title: uiText('이미지'), desc: uiText('줄이고, 자르고, 가리고, 바꿉니다'), hue: 'pink' },
  { id: 'make', title: uiText('만들기·보기'), desc: uiText('QR 코드, 서명·도장, 보기·비교'), hue: 'slate' },
];

export const TOOLS = [
  // ── 정리 ──
  { id: 'merge', also: ['hangul'], cat: 'organize', icon: 'merge', title: uiText('PDF 합치기'), desc: uiText('PDF·한글·사진을 한 파일로'), kw: 'hwp hwpx 한컴 사진 병합 결합 붙이기 묶기 양면 스캔 앞면 뒷면 교차 번갈아 merge interleave' },
  { id: 'split', cat: 'organize', icon: 'split', title: uiText('PDF 나누기'), desc: uiText('쪽 수·범위·책갈피 기준으로 분할'), kw: '분할 쪼개기 split 나눔' },
  { id: 'organize', cat: 'organize', icon: 'grid', title: uiText('PDF 쪽 정리'), desc: uiText('순서 바꾸기·삭제·회전·끼워 넣기'), kw: '페이지 구성 편집 순서 정렬 삽입 빈 쪽 organize' },
  { id: 'extract-pages', mod: 'organize', preset: { mode: 'extract' }, cat: 'organize', icon: 'extract', title: uiText('쪽 추출'), desc: uiText('고른 쪽만 새 PDF로 저장'), kw: '페이지 추출 뽑기 extract' },
  { id: 'delete-pages', mod: 'organize', preset: { mode: 'delete' }, cat: 'organize', icon: 'trash', title: uiText('쪽 삭제'), desc: uiText('필요 없는 쪽 지우기'), kw: '페이지 삭제 제거 지우기 delete' },
  { id: 'rotate-pages', mod: 'organize', preset: { mode: 'rotate' }, cat: 'organize', icon: 'rotate', title: uiText('쪽 회전'), desc: uiText('누운 쪽을 바로 세우기'), kw: '페이지 회전 돌리기 rotate 가로 세로' },
  { id: 'nup', cat: 'organize', icon: 'nup', title: uiText('모아 찍기'), desc: uiText('한 장에 2·4·6·9쪽씩 담기'), kw: '한 장당 페이지 수 n-up 다쪽 인쇄 분할 인쇄 학습지 축소' },
  { id: 'booklet', cat: 'organize', icon: 'book', title: uiText('소책자 만들기'), desc: uiText('반으로 접어 묶는 책자 순서로 배치'), kw: '책자 제본 문집 booklet 중철' },
  { id: 'poster', cat: 'organize', icon: 'poster', title: uiText('포스터 나눠 찍기'), desc: uiText('한 쪽을 A4 여러 장으로 크게'), kw: '포스터 인쇄 확대 대형 분할 게시물 환경미화' },
  { id: 'halve', cat: 'organize', icon: 'halve', title: uiText('쪽 반으로 자르기'), desc: uiText('펼침면 스캔을 한 쪽씩으로'), kw: '페이지 반 자르기 양면 스캔 책 분리 절반' },
  { id: 'bookmarks', cat: 'organize', icon: 'bookmark', title: uiText('책갈피(목차) 넣기'), desc: uiText('누르면 이동하는 목차 만들기'), kw: '북마크 목차 outline 개요' },

  // ── 편집 ──
  { id: 'edit', mod: 'editor', cat: 'edit', icon: 'edit', title: uiText('PDF 편집'), desc: uiText('글자·도형·이미지·필기를 얹기'), kw: '편집 글쓰기 텍스트 도형 그리기 주석 edit' },
  { id: 'fill', mod: 'editor', preset: { tool: 'text' }, cat: 'edit', icon: 'form', title: uiText('양식에 글자 채우기'), desc: uiText('신청서·서식 PDF에 바로 입력'), kw: 'PDF 작성 서식 채우기 신청서 입력 fill form' },
  { id: 'annotate', mod: 'editor', preset: { tool: 'highlight' }, cat: 'edit', icon: 'highlight', title: uiText('형광펜·필기'), desc: uiText('밑줄 긋고 손글씨로 메모'), kw: '주석 달기 형광펜 밑줄 필기 펜 annotate' },
  { id: 'sign', mod: 'editor', preset: { tool: 'sign' }, cat: 'edit', icon: 'sign', title: uiText('서명·도장 넣기'), desc: uiText('서명을 그리거나 도장 이미지를 얹기'), kw: '서명 사인 도장 직인 sign 결재' },
  { id: 'watermark', cat: 'edit', icon: 'droplet', title: uiText('워터마크'), desc: uiText('‘대외비’ 같은 글자나 로고를 깔기'), kw: '워터마크 배경 글자 대외비 사본 로고 watermark' },
  { id: 'page-numbers', cat: 'edit', icon: 'hash', title: uiText('쪽 번호 넣기'), desc: uiText('위치·형식·시작 번호를 골라서'), kw: '페이지 번호 쪽수 매기기 page number' },
  { id: 'header-footer', cat: 'edit', icon: 'header', title: uiText('머리글·바닥글'), desc: uiText('학교명·날짜·문서 제목을 쪽마다'), kw: '머리말 꼬리말 header footer 날짜' },
  { id: 'crop', cat: 'edit', icon: 'crop', title: uiText('PDF 자르기'), desc: uiText('여백을 잘라내거나 영역만 남기기'), kw: '자르기 여백 제거 crop 트리밍' },
  { id: 'resize', cat: 'edit', icon: 'resize', title: uiText('용지 크기 바꾸기'), desc: uiText('A4·B5·A3로 맞추고 여백 주기'), kw: '페이지 크기 변경 용지 A4 B4 B5 A3 확대 축소 여백 resize' },
  { id: 'overlay', cat: 'edit', icon: 'layers', title: uiText('PDF 겹치기'), desc: uiText('서식·테두리 PDF를 위나 아래에 깔기'), kw: '오버레이 겹치기 배경 레터헤드 overlay' },
  { id: 'metadata', cat: 'edit', icon: 'info', title: uiText('문서 정보 보기·수정'), desc: uiText('제목·작성자·쪽 크기 확인하고 고치기'), kw: '메타데이터 문서 정보 속성 작성자 제목 info' },

  // ── 보안·개인정보 ──
  { id: 'redact', cat: 'security', icon: 'redact', title: uiText('개인정보 가리기'), desc: uiText('이름·주민번호를 완전히 지워서 가리기'), kw: '블라인드 처리 가리기 마스킹 개인정보 검게 칠하기 redact 비식별' },
  { id: 'protect', cat: 'security', icon: 'lock', title: uiText('PDF 암호 걸기'), desc: uiText('열기 암호·인쇄·복사 제한'), kw: '보호 암호 비밀번호 잠금 protect encrypt' },
  { id: 'unlock', cat: 'security', icon: 'unlock', title: uiText('PDF 암호 풀기'), desc: uiText('암호와 편집 제한 없애기'), kw: '잠금 해제 암호 제거 unlock decrypt 제한' },
  { id: 'remove-metadata', mod: 'metadata', preset: { mode: 'remove' }, cat: 'security', icon: 'eraser', title: uiText('작성자 정보 지우기'), desc: uiText('작성자·프로그램 기록을 삭제'), kw: '메타데이터 제거 작성자 삭제 개인정보' },
  { id: 'flatten', cat: 'security', icon: 'flatten', title: uiText('PDF 평면화'), desc: uiText('입력 칸·주석을 고칠 수 없게 굳히기'), kw: '평면화 병합 양식 고정 flatten' },
  { id: 'rasterize', mod: 'raster', preset: { mode: 'color' }, cat: 'security', icon: 'raster', title: uiText('이미지 PDF로 바꾸기'), desc: uiText('글자를 긁거나 고칠 수 없게'), kw: '래스터화 이미지화 복사 방지 rasterize' },
  { id: 'password', cat: 'security', icon: 'key', title: uiText('암호 만들기'), desc: uiText('안전한 무작위 암호 생성'), kw: '비밀번호 생성 password' },

  // ── 최적화·복구 ──
  { id: 'compress', cat: 'optimize', icon: 'compress', title: uiText('PDF 용량 줄이기'), desc: uiText('메일·메신저로 보내기 좋게'), kw: '압축 용량 줄이기 최적화 compress 크기' },
  { id: 'ocr', cat: 'optimize', icon: 'ocr', title: uiText('글자 인식 (OCR)'), desc: uiText('스캔본을 검색·복사되는 PDF로'), kw: 'OCR 문자 인식 스캔 검색 가능 텍스트' },
  { id: 'grayscale', mod: 'raster', preset: { mode: 'gray' }, cat: 'optimize', icon: 'palette', title: uiText('흑백으로 바꾸기'), desc: uiText('컬러 잉크를 아끼는 흑백 PDF'), kw: '그레이스케일 흑백 회색 grayscale 잉크 절약' },
  { id: 'invert', mod: 'raster', preset: { mode: 'invert' }, cat: 'optimize', icon: 'invert', title: uiText('색 반전'), desc: uiText('어두운 배경 자료를 인쇄용으로'), kw: '색상 반전 invert 다크 배경 슬라이드' },
  { id: 'repair', mod: 'qpdf-ops', preset: { op: 'repair' }, cat: 'optimize', icon: 'wrench', title: uiText('PDF 복구'), desc: uiText('열리지 않는 PDF 고쳐 보기'), kw: '복구 손상 고치기 repair' },
  { id: 'web-optimize', mod: 'qpdf-ops', preset: { op: 'linearize' }, cat: 'optimize', icon: 'globe', title: uiText('웹용 최적화'), desc: uiText('홈페이지에서 빨리 열리게'), kw: '웹 최적화 빠른 웹 보기 linearize 홈페이지 게시' },

  // ── PDF로 변환 ──
  { id: 'image-to-pdf', also: ['image'], cat: 'to-pdf', icon: 'image-to-pdf', title: uiText('이미지를 PDF로'), desc: uiText('JPG·PNG·HEIC 사진을 PDF로 묶기'), kw: 'JPG PNG HEIC WEBP SVG 사진 이미지 PDF로 변환 jpg를 pdf로' },
  { id: 'hwp-to-pdf', also: ['to-pdf'], cat: 'hangul', icon: 'hwp', title: uiText('한글(HWP)을 PDF로'), desc: uiText('HWP·HWPX 파일을 열어 PDF로'), kw: '한글 한컴 hwp hwpx 변환 보기 뷰어 아래아한글' },
  { id: 'hwp-copies', cat: 'hangul', icon: 'hwpx', title: uiText('한글 양식 채우기'), desc: uiText('문구를 바꿔 반별 사본 만들기'), kw: '한컴 가정통신문 학급 안내장 이름표 치환 찾기 바꾸기 메일 머지 hwp hwpx template fill copies replace class mail merge' },
  { id: 'hwp-batch', also: ['to-pdf'], cat: 'hangul', icon: 'hwp', title: uiText('한글 일괄 변환'), desc: uiText('HWP·HWPX를 PDF, PNG, TXT로'), kw: '한컴 아래아한글 여러 파일 일괄 본문 글자 추출 텍스트 이미지 변환 batch hangul text extract zip' },
  { id: 'doc-to-pdf', cat: 'to-pdf', icon: 'doc', title: uiText('문서를 PDF로'), desc: uiText('Word·Excel·텍스트·마크다운을 PDF로'), kw: 'word docx excel xlsx csv txt 텍스트 markdown html 워드 엑셀 변환' },
  { id: 'camera', cat: 'to-pdf', icon: 'camera', title: uiText('카메라로 스캔'), desc: uiText('태블릿·노트북 카메라로 찍어 PDF로'), kw: '카메라 촬영 스캔 scan 실물' },

  // ── PDF에서 변환 ──
  { id: 'pdf-to-image', cat: 'from-pdf', icon: 'jpg', title: uiText('PDF를 이미지로'), desc: uiText('쪽마다 JPG·PNG로 저장'), kw: 'PDF를 JPG로 PNG로 이미지 변환 그림 캡처' },
  { id: 'pdf-to-pptx', cat: 'from-pdf', icon: 'ppt', title: uiText('PDF를 PPT로'), desc: uiText('쪽마다 슬라이드 한 장으로'), kw: '파워포인트 powerpoint pptx 슬라이드 발표 수업' },
  { id: 'pdf-to-docx', cat: 'from-pdf', icon: 'word', title: uiText('PDF를 Word로'), desc: uiText('글자를 뽑아 고칠 수 있는 문서로'), kw: '워드 word docx 변환 편집' },
  { id: 'pdf-to-hwpx', also: ['hangul'], cat: 'from-pdf', icon: 'hwpx', title: uiText('PDF를 한글(HWPX)로'), desc: uiText('한글에서 고칠 수 있게 변환 (시험판)'), kw: '한글 hwp hwpx 변환 한컴 아래아한글' },
  { id: 'pdf-to-xlsx', cat: 'from-pdf', icon: 'xlsx', title: uiText('PDF 표를 Excel로'), desc: uiText('표의 글자를 칸에 맞춰 옮기기'), kw: '엑셀 excel xlsx 표 추출 명렬표 성적' },
  { id: 'pdf-to-text', cat: 'from-pdf', icon: 'text', title: uiText('PDF 글자 추출'), desc: uiText('본문 글자만 복사하거나 TXT로'), kw: '텍스트 추출 복사 txt 글자 text' },
  { id: 'extract-images', cat: 'from-pdf', icon: 'image', title: uiText('PDF 속 이미지 꺼내기'), desc: uiText('문서에 들어 있는 사진을 원본대로'), kw: '이미지 추출 사진 꺼내기 extract images' },

  // ── 이미지 ──
  { id: 'svg-edit', cat: 'image', icon: 'svg-edit', title: uiText('SVG 이미지 편집'), desc: uiText('벡터 그림의 도형·색·글자를 고치기'), kw: 'svg 벡터 일러스트 아이콘 로고 도형 패스 그리기 편집' },
  { id: 'image-to-hwpx', also: ['hangul'], cat: 'image', icon: 'hwpx', title: uiText('사진을 한글(HWPX)로'), desc: uiText('한 쪽에 사진 한 장과 제목 넣기'), kw: '이미지 한글 사진첩 보고서 현장학습 한컴 hwp hwpx photo album pictures hangul report' },
  { id: 'image-compress', cat: 'image', icon: 'image-compress', title: uiText('이미지 용량 줄이기'), desc: uiText('‘500KB 이하’처럼 목표 용량에 맞추기'), kw: '이미지 압축 용량 줄이기 사진 크기 kb 업로드 제한 나이스' },
  { id: 'image-convert', cat: 'image', icon: 'swap', title: uiText('이미지 형식 바꾸기'), desc: uiText('HEIC·WEBP·PNG·JPG 서로 변환'), kw: 'HEIC를 JPG로 WEBP PNG JPG 변환 아이폰 사진 svg convert' },
  { id: 'image-resize', cat: 'image', icon: 'shrink', title: uiText('이미지 크기 바꾸기'), desc: uiText('픽셀·비율로 한꺼번에 줄이기'), kw: '리사이즈 크기 조절 픽셀 해상도 resize' },
  { id: 'image-crop', cat: 'image', icon: 'image-crop', title: uiText('이미지 자르기'), desc: uiText('증명사진 비율 등으로 잘라내기'), kw: '자르기 크롭 crop 증명사진 비율 3x4' },
  { id: 'image-rotate', cat: 'image', icon: 'image-rotate', title: uiText('이미지 회전·뒤집기'), desc: uiText('90° 돌리기, 좌우·상하 반전'), kw: '회전 뒤집기 반전 flip rotate' },
  { id: 'image-mosaic', cat: 'image', icon: 'mosaic', title: uiText('모자이크·가리기'), desc: uiText('얼굴·이름표·번호판을 가리기'), kw: '모자이크 블러 가리기 얼굴 초상권 개인정보 blur' },
  { id: 'image-remove-bg', cat: 'image', icon: 'remove-bg', title: uiText('배경 투명하게'), desc: uiText('도장·서명 스캔의 흰 배경 지우기'), kw: '배경 제거 투명 도장 서명 직인 누끼 png' },
  { id: 'image-adjust', cat: 'image', icon: 'sliders', title: uiText('밝기·색 보정'), desc: uiText('밝기·대비·흑백·선명하게'), kw: '밝기 대비 채도 흑백 보정 필터 adjust' },
  { id: 'image-scan', cat: 'image', icon: 'scan', title: uiText('문서 사진 보정'), desc: uiText('휴대폰으로 찍은 문서를 스캔본처럼'), kw: '스캔 보정 기울기 문서 사진 흑백 선명 그림자 제거 deskew' },
  { id: 'image-watermark', cat: 'image', icon: 'image-watermark', title: uiText('이미지 워터마크'), desc: uiText('학교명·로고를 사진에 한꺼번에'), kw: '워터마크 로고 글자 넣기 watermark 출처' },
  { id: 'image-merge', cat: 'image', icon: 'stitch', title: uiText('이미지 이어 붙이기'), desc: uiText('가로·세로·바둑판으로 한 장에'), kw: '이미지 합치기 이어붙이기 콜라주 캡처 붙이기 collage' },
  { id: 'image-split', cat: 'image', icon: 'scissors', title: uiText('이미지 나누기'), desc: uiText('긴 캡처나 큰 그림을 여러 조각으로'), kw: '이미지 분할 자르기 조각 긴 캡처 split' },
  { id: 'id-photo', cat: 'image', icon: 'idcard', title: uiText('증명사진 인쇄판'), desc: uiText('사진 한 장을 A4·4×6에 여러 장 배치'), kw: '증명사진 반명함 여권 사진 인화 배치 학생증' },
  { id: 'image-ocr', cat: 'image', icon: 'image-ocr', title: uiText('이미지 글자 인식'), desc: uiText('사진·캡처 속 글자를 복사'), kw: 'OCR 문자 인식 사진 글자 추출 캡처' },
  { id: 'image-exif', cat: 'image', icon: 'shield', title: uiText('사진 위치정보 지우기'), desc: uiText('촬영 장소·기기 정보(EXIF) 삭제'), kw: 'EXIF 메타데이터 위치 GPS 삭제 개인정보 사진 정보' },

  // ── 만들기·보기 ──
  { id: 'qr', cat: 'make', icon: 'qr', title: uiText('QR 코드 만들기'), desc: uiText('설문·자료 링크를 QR로'), kw: 'QR 큐알 코드 생성 링크 설문' },
  { id: 'qr-read', cat: 'make', icon: 'qr-read', title: uiText('QR 코드 읽기'), desc: uiText('QR 이미지에서 링크 뽑기'), kw: 'QR 큐알 코드 읽기 해석 스캔 링크 추출 주소 디코드' },
  { id: 'stamp', href: english ? 'stamp/?lang=en' : 'stamp/', cat: 'make', icon: 'stamp', title: uiText('서명·도장 만들기'), desc: uiText('이름만 넣으면 서명·도장 이미지 완성'), kw: '서명 도장 직인 결재인 만들기 스튜디오' },
  { id: 'viewer', cat: 'make', icon: 'eye', title: uiText('PDF 보기·인쇄'), desc: uiText('설치 없이 열어 보고 검색·인쇄'), kw: '뷰어 보기 읽기 검색 인쇄 viewer print' },
  { id: 'compare', cat: 'make', icon: 'compare', title: uiText('PDF 비교'), desc: uiText('두 문서에서 달라진 곳 찾기'), kw: '비교 차이 변경 대조 compare diff' },
];

/** 홈 화면의 “학교에서 자주 하는 일” */
export const SCENARIOS = [
  { text: uiText('한글·PDF·사진을 한 파일로'), id: 'merge' },
  { text: uiText('한 쪽에 사진 한 장씩'), id: 'image-to-hwpx' },
  { text: uiText('가정통신문을 배포용 PDF로'), id: 'hwp-to-pdf' },
  { text: uiText('쪽 순서 바꾸기와 삭제'), id: 'organize' },
  { text: uiText('학습지 두 쪽을 종이 한 장에'), id: 'nup' },
  { text: uiText('스캔한 명단에서 이름·번호 지우기'), id: 'redact' },
  { text: uiText('용량이 커서 안 보내지는 PDF 줄이기'), id: 'compress' },
  { text: uiText('사진을 500KB 이하로 줄이기'), id: 'image-compress' },
  { text: uiText('아이폰 사진(HEIC)을 JPG로'), id: 'image-convert' },
  { text: uiText('활동사진 속 얼굴 모자이크'), id: 'image-mosaic' },
  { text: uiText('도장 스캔의 배경을 투명하게'), id: 'image-remove-bg' },
  { text: uiText('PDF 자료를 PPT 슬라이드로'), id: 'pdf-to-pptx' },
  { text: uiText('스캔본을 글자 검색되게 (OCR)'), id: 'ocr' },
  { text: uiText('신청서 PDF에 바로 입력·서명'), id: 'fill' },
];

export const DEFAULT_FAVORITES = ['merge', 'organize', 'compress', 'hwp-to-pdf', 'image-to-pdf', 'pdf-to-image', 'redact', 'image-compress'];

const byId = new Map(TOOLS.map(t => [t.id, t]));
export const getTool = id => byId.get(id);
export const moduleOf = t => `./tools/${t.mod || t.id}.js`;
