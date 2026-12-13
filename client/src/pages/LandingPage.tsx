import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, BookOpen, Boxes, CheckCircle2, Clock, Database, Download,
  ExternalLink, Eye, FileSpreadsheet, FileText, Globe, LayoutDashboard,
  PackageCheck, ShieldCheck, Smartphone, Sparkles, Stamp, Users, WalletCards,
} from 'lucide-react';
import { ProductManual, ProductOverview } from '../components/ProductGuide';
import { manualDownloads } from '../content/productGuide';
import { Button, Panel } from '../components/ui';
import '../styles/WorkflowTheme.css';
import './LandingPage.css';

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const [viewMode, setViewMode] = React.useState<'preview' | 'manual'>('preview');

  const handleGuideKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'preview' : event.key === 'End' ? 'manual' :
      event.currentTarget.id === 'guide-tab-preview' ? 'manual' : 'preview';
    setViewMode(next);
    document.getElementById('guide-tab-' + next)?.focus();
  };

  const scrollToManuals = () => {
    const section = document.getElementById('landing-manuals');
    if (!section) return;
    section.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  const features = [
    { icon: <Clock />, title: '실시간 근태·휴가 관리', description: '출퇴근 기록, 월별 달력, 입사일 연동 연차와 권한별 휴가 승인을 한곳에서 관리합니다.' },
    { icon: <FileText />, title: '전자결재·지출·서류 발급', description: '지출결의·영수증 ZIP, 직인 포함 공문·재직·경력증명서, 별도 기안·업무보고 PDF를 보관합니다.' },
    { icon: <Users />, title: '조직·인사·급여 자동화', description: '정규직·비정규직(3.3%/8.8%) 급여 계산, 17열 Excel 정정, 월별·연간 급여명세서 PDF를 발행합니다.' },
    { icon: <Boxes />, title: '품목·재고·합성세트 ERP', description: '일반상품과 합성세트의 종합 재고 그리드, 창고별 수량·원가, 창고 이동과 보관·차용을 추적합니다.' },
    { icon: <WalletCards />, title: '입출고·미수금·월마감 ERP', description: '품목 부분 검색 입출고, Excel 기초 통합 이관, 거래명세표 PDF, 미수금 수금 배분과 월마감 잠금을 제공합니다.' },
    { icon: <Globe />, title: '수출서류 자동화 (Offer·PI·CI·PL)', description: 'ERP 재고·거래처 연동, 3단계 HS Code AI 추천, 인장·서명 A4 미리보기·PDF 및 7시트 Excel을 즉시 생성합니다.' },
  ];

  const exportHighlights = [
    { icon: <Boxes />, title: 'ERP 재고·거래처 즉시 연동', desc: '회사 ERP 품목과 해외 바이어 정보를 불러와 수출 품목에 반영하고, 품목별 확정 HS Code를 회사 단위로 저장합니다.' },
    { icon: <Sparkles />, title: '3단계 하이브리드 HS Code AI 추천', desc: '다산업군 HSK 10단위 사전, 관세청 OpenAPI, 실시간 AI 보조추천과 관세청 CLIP 링크로 품목분류를 빠르게 검증합니다.' },
    { icon: <Stamp />, title: '인장·서명 등록 및 A4 미리보기', desc: '회사 직인 자동 승계 또는 영문 스탬프·서명(mm 실제 크기)을 적용해 PDF 출력 전 A4 미리보기로 4종 서류를 점검합니다.' },
    { icon: <FileSpreadsheet />, title: '4종 A4 PDF · 7시트 Excel 출력', desc: 'Offer Sheet · PI · CI · PL 개별/통합 A4 PDF와 수식·검증식 포함 7시트 Excel을 공문 채번·실물 재고 차감 없이 생성합니다.' },
  ];

  return (
    <div className="workflow-theme landing-page">
      <nav className="landing-nav" aria-label="서비스 안내">
        <div className="landing-wrap landing-nav-inner">
          <button type="button" onClick={() => navigate('/')} className="landing-brand" aria-label="HR FLOW 홈"><span className="landing-brand-mark" aria-hidden="true">HF</span><span>HR FLOW</span></button>
          <div className="landing-nav-actions">
            <Button type="button" onClick={() => navigate('/login')} className="wf-btn-quiet">로그인</Button>
            <Button type="button" onClick={() => navigate('/login')} className="wf-btn-primary">무료로 시작하기</Button>
          </div>
        </div>
      </nav>
      <main>
        <section className="landing-wrap landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <p className="landing-eyebrow"><span aria-hidden="true" />SaaS Cloud HR · Inventory ERP · Export Docs Platform</p>
            <h1 id="landing-title">인사·급여·재고 ERP부터 수출서류까지<br /><em>하나의 클라우드 경영 플랫폼</em></h1>
            <p className="landing-hero-description">근태·휴가·전자결재·급여명세서, 품목·입출고·미수금·월마감 ERP, 그리고 ERP 재고와 연동되는 HS Code AI 추천·인장/서명 A4 수출서류(Offer·PI·CI·PL)까지 하나의 워크스페이스에서 처리하세요.</p>
            <div className="landing-hero-actions">
              <Button type="button" onClick={() => navigate('/login')} className="wf-btn-primary">지금 무료로 체험하기<ArrowRight aria-hidden="true" /></Button>
              <Button type="button" onClick={scrollToManuals} className="landing-manual-jump"><Download aria-hidden="true" />매뉴얼 PDF 받기</Button>
              <span className="landing-trial-note"><ShieldCheck aria-hidden="true" />90일 무료 체험 · 신용카드 불필요</span>
            </div>
          </div>
          <Panel as="aside" className="landing-workspace" aria-labelledby="landing-workspace-title">
            <div className="landing-workspace-head"><span className="landing-workspace-icon"><LayoutDashboard aria-hidden="true" /></span><div><p>HR FLOW · ERP · EXPORT WORKSPACE</p><h2 id="landing-workspace-title">인사·급여·재고 ERP·수출서류를 한곳에서</h2></div></div>
            <div className="landing-workspace-rows">
              <div><Clock aria-hidden="true" /><div><h3>개인 업무 · 전자결재</h3><p>근태·휴가·지출결의·기안·업무보고·공문·증명서</p></div></div>
              <div><Users aria-hidden="true" /><div><h3>인사·급여 운영</h3><p>조직·인사카드·4대보험 급여·17열 Excel 정정·PDF 명세서</p></div></div>
              <div><Boxes aria-hidden="true" /><div><h3>재고관리 ERP</h3><p>품목·합성세트·입출고·거래명세표·미수금·월마감</p></div></div>
              <div><Globe aria-hidden="true" /><div><h3>미확정 수출서류 (CI·PL)</h3><p>ERP 재고 연동·HS Code AI 추천·A4 미리보기·PDF 출력</p></div></div>
            </div>
            <div className="landing-workflow" aria-label="업무 처리 흐름"><span>신청·입출고</span><ArrowRight aria-hidden="true" /><span>결재·HS검증</span><ArrowRight aria-hidden="true" /><span>A4 PDF·월마감</span></div>
          </Panel>
        </section>

        <section className="landing-wrap landing-export" aria-labelledby="landing-export-title">
          <div className="landing-section-head">
            <div>
              <p className="landing-eyebrow">NEW · EXPORT DOCUMENT AUTOMATION</p>
              <h2 id="landing-export-title">ERP 재고와 연결된 미확정 수출서류 자동화</h2>
              <p>서류 발급 메뉴 안의 독립 워크스페이스에서 공문 채번이나 실물 재고 차감 없이 Offer Sheet · PI · CI · PL을 작성하고 A4 PDF로 즉시 출력합니다.</p>
            </div>
          </div>
          <div className="landing-export-grid">
            <div className="landing-export-list">
              {exportHighlights.map(item => (
                <Panel as="article" key={item.title} className="landing-export-item">
                  <span className="landing-feature-icon" aria-hidden="true">{item.icon}</span>
                  <div className="min-w-0">
                    <h3>{item.title}</h3>
                    <p>{item.desc}</p>
                  </div>
                </Panel>
              ))}
            </div>
            <Panel as="aside" className="landing-export-preview" aria-label="수출서류 자동 검증 및 출력 규격">
              <div className="landing-export-preview-head">
                <span className="landing-manual-badge">독립 Cloud Run · 테넌트 격리</span>
                <span className="landing-export-preview-chip"><Eye aria-hidden="true" />A4 미리보기 지원</span>
              </div>
              <h3>한 번의 입력으로 4종 수출서류 동시 구성</h3>
              <p>수출자·바이어·무역조건·품목·패킹 데이터를 입력하면 금액·중량·CBM과 HS Code 10자리를 자동 검증합니다.</p>
              <dl className="landing-export-specs">
                <div>
                  <dt>지원 서류 세트</dt>
                  <dd>Offer Sheet · PI · CI · PL</dd>
                </div>
                <div>
                  <dt>자동 검증 항목</dt>
                  <dd>PI=CI 대사 · N.W.≤G.W. · HS 10자리</dd>
                </div>
                <div>
                  <dt>출력 포맷</dt>
                  <dd>A4 세로 PDF (100% 실제 치수) · 7시트 Excel</dd>
                </div>
                <div>
                  <dt>보안·격리 원칙</dt>
                  <dd>회사별 인증 검증 · ERP 실물 재고 비차감</dd>
                </div>
              </dl>
              <div className="landing-export-docs-tags" aria-label="생성 가능 서류 목록">
                <span><PackageCheck aria-hidden="true" />Commercial Invoice</span>
                <span><PackageCheck aria-hidden="true" />Packing List</span>
                <span><PackageCheck aria-hidden="true" />Proforma Invoice</span>
                <span><PackageCheck aria-hidden="true" />Offer Sheet</span>
              </div>
            </Panel>
          </div>
        </section>

        <section id="landing-manuals" className="landing-wrap landing-manuals" aria-labelledby="landing-manuals-title">
          <div className="landing-section-head">
            <div>
              <p className="landing-eyebrow">USER MANUALS · PDF DOWNLOAD</p>
              <h2 id="landing-manuals-title">사용자 매뉴얼 PDF 다운로드</h2>
              <p>구축된 인사·급여·전자결재 매뉴얼과 재고관리 ERP 매뉴얼을 최신 PDF 파일로 바로 내려받을 수 있습니다.</p>
            </div>
          </div>
          <div className="landing-manual-grid">
            {manualDownloads.map(manual => (
              <Panel as="article" key={manual.id} className="landing-manual-card">
                <div className="landing-manual-top">
                  <span className="landing-manual-icon" aria-hidden="true">
                    {manual.id === 'erp' ? <Boxes /> : <BookOpen />}
                  </span>
                  <span className="landing-manual-badge">{manual.badge}</span>
                </div>
                <h3>{manual.title}</h3>
                <p className="landing-manual-desc">{manual.description}</p>
                <ul className="landing-manual-list">
                  {manual.highlights.map(item => (
                    <li key={item}>
                      <CheckCircle2 aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <div className="landing-manual-foot">
                  <span className="landing-manual-meta">{manual.meta}</span>
                  <div className="landing-manual-actions">
                    <a
                      href={manual.href}
                      download={manual.fileName}
                      className="wf-btn wf-btn-primary"
                    >
                      <Download aria-hidden="true" />
                      <span>PDF 다운로드</span>
                    </a>
                    <a
                      href={manual.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="wf-btn"
                    >
                      <ExternalLink aria-hidden="true" />
                      <span>미리보기</span>
                      <span className="sr-only"> (새 탭)</span>
                    </a>
                  </div>
                </div>
              </Panel>
            ))}
          </div>
        </section>

        <section className="landing-wrap landing-guide" aria-labelledby="landing-guide-title">
          <div className="landing-section-head">
            <div><p className="landing-eyebrow">PRODUCT GUIDE</p><h2 id="landing-guide-title">기능과 사용 방법</h2><p>인사·급여·전자결재부터 재고관리 ERP까지 주요 기능과 역할별 업무 절차를 확인하세요.</p></div>
            <div role="tablist" aria-label="제품 기능 안내" className="landing-guide-tabs">
              <button id="guide-tab-preview" role="tab" aria-selected={viewMode === 'preview'} aria-controls="guide-panel-preview" tabIndex={viewMode === 'preview' ? 0 : -1} onKeyDown={handleGuideKey} onClick={() => setViewMode('preview')}><LayoutDashboard aria-hidden="true" />기능 한눈에 보기</button>
              <button id="guide-tab-manual" role="tab" aria-selected={viewMode === 'manual'} aria-controls="guide-panel-manual" tabIndex={viewMode === 'manual' ? 0 : -1} onKeyDown={handleGuideKey} onClick={() => setViewMode('manual')}><FileText aria-hidden="true" />기능요약 설명서</button>
            </div>
          </div>
          <Panel className="landing-guide-panel">
            <div id="guide-panel-preview" role="tabpanel" aria-labelledby="guide-tab-preview" tabIndex={0} hidden={viewMode !== 'preview'} className="landing-guide-content"><ProductOverview /></div>
            <div id="guide-panel-manual" role="tabpanel" aria-labelledby="guide-tab-manual" tabIndex={0} hidden={viewMode !== 'manual'} className="landing-guide-content"><ProductManual /></div>
          </Panel>
        </section>

        <section className="landing-wrap landing-features" aria-labelledby="landing-features-title">
          <div className="landing-section-head"><div><p className="landing-eyebrow">CONNECTED HR · ERP · EXPORT</p><h2 id="landing-features-title">하나의 플랫폼, 연결된 HR · ERP · 수출 업무</h2><p>인사·급여, 재고·입출고·미수금, 그리고 수출서류 자동화를 하나의 계정과 권한 체계로 통합합니다.</p></div></div>
          <div className="landing-feature-grid">{features.map(feature => <Panel as="article" key={feature.title} className="landing-feature"><span className="landing-feature-icon" aria-hidden="true">{feature.icon}</span><h3>{feature.title}</h3><p>{feature.description}</p></Panel>)}</div>
        </section>

        <section className="landing-benefits" aria-labelledby="landing-benefits-title">
          <div className="landing-wrap landing-benefits-grid">
            <div>
              <p className="landing-eyebrow">YOUR COMPANY, YOUR WORKSPACE</p>
              <h2 id="landing-benefits-title">신뢰할 수 있는<br />클라우드 SaaS 아키텍처</h2>
              <div className="landing-benefit-list">{[
                { icon: <Database />, title: '회사별 데이터 격리와 서버 검증', desc: 'HR과 ERP 모든 데이터에 회사별 접근 권한과 서버 검증, 감사 이력 및 월마감 잠금을 적용합니다.' },
                { icon: <Smartphone />, title: '데스크톱·모바일 최적화', desc: '화면 크기에 맞춘 반응형 웹에서 근태·결재부터 재고 조회와 입출고 확인까지 처리합니다.' },
                { icon: <Globe />, title: '로그인 ID 도메인·역할 통합 관리', desc: '회사별 로그인 도메인 관리와 HR·ERP 세분화 권한으로 입·퇴사 및 보직 변경에 즉시 대응합니다.' },
              ].map(item => <div key={item.title}><span className="landing-benefit-icon" aria-hidden="true">{item.icon}</span><div><h3>{item.title}</h3><p>{item.desc}</p></div></div>)}</div>
            </div>
            <Panel as="aside" className="landing-trial-card"><span className="landing-trial-badge">90일 무료 체험</span><h2>지금 가입하고<br />90일간 무료로 체험하세요</h2><p>회사 설정부터 인사·급여·전자결재, 재고관리 ERP까지 권한에 맞는 기능을 체험할 수 있습니다.</p><Button type="button" onClick={() => navigate('/login')} className="wf-btn-primary">무료 시작하기<ArrowRight aria-hidden="true" /></Button></Panel>
          </div>
        </section>
      </main>
      <footer className="landing-footer"><div className="landing-wrap landing-footer-inner"><div className="landing-brand"><span className="landing-brand-mark" aria-hidden="true">HF</span><span>HR FLOW</span></div><p>© 2026 HR FLOW. All rights reserved.</p><div className="landing-footer-legal"><span>이용약관</span><span>개인정보처리방침</span></div></div></footer>
    </div>
  );
};
