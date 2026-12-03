import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, BookOpen, Boxes, CheckCircle2, Clock, Database, Download,
  ExternalLink, FileText, Globe, LayoutDashboard, PackageCheck, ShieldCheck,
  Smartphone, Users, WalletCards,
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
    { icon: <FileText />, title: '전자결재·지출·서류 발급', description: '지출결의·영수증 ZIP, 직인 포함 공문·재직·경력증명서, 기안·업무보고 PDF를 보관합니다.' },
    { icon: <Users />, title: '조직·인사·급여 자동화', description: '정규직·비정규직(3.3%/8.8%) 급여 계산, 17열 Excel 정정, 월별·연간 급여명세서 PDF를 발행합니다.' },
    { icon: <Boxes />, title: '품목·재고·합성세트 ERP', description: '일반상품과 합성세트의 종합 재고 그리드, 창고별 수량·원가, 창고 이동과 보관·차용을 추적합니다.' },
    { icon: <PackageCheck />, title: '입고·출고·Excel 통합 이관', description: '품목 부분 검색 입출고와 기초재고 원가 확정, 기존 수불부 Excel 표준·기초 통합 이관을 지원합니다.' },
    { icon: <WalletCards />, title: '미수금·거래명세표·월마감', description: '출고 연계 거래명세표 PDF 발행, 거래처 미수금·수금 자동/부분배분, 월마감 잠금과 감사 이력을 제공합니다.' },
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
            <p className="landing-eyebrow"><span aria-hidden="true" />SaaS Cloud HR &amp; Inventory ERP Platform</p>
            <h1 id="landing-title">인사·급여부터 재고 ERP까지<br /><em>하나의 클라우드 경영 플랫폼</em></h1>
            <p className="landing-hero-description">근태·휴가·전자결재·급여명세서와 품목·입출고·거래명세표·미수금·월마감 ERP까지. 기업 운영의 핵심 업무를 권한에 맞춘 하나의 워크스페이스에서 처리하세요.</p>
            <div className="landing-hero-actions">
              <Button type="button" onClick={() => navigate('/login')} className="wf-btn-primary">지금 무료로 체험하기<ArrowRight aria-hidden="true" /></Button>
              <Button type="button" onClick={scrollToManuals} className="landing-manual-jump"><Download aria-hidden="true" />매뉴얼 PDF 받기</Button>
              <span className="landing-trial-note"><ShieldCheck aria-hidden="true" />90일 무료 체험 · 신용카드 불필요</span>
            </div>
          </div>
          <Panel as="aside" className="landing-workspace" aria-labelledby="landing-workspace-title">
            <div className="landing-workspace-head"><span className="landing-workspace-icon"><LayoutDashboard aria-hidden="true" /></span><div><p>HR FLOW &amp; ERP WORKSPACE</p><h2 id="landing-workspace-title">인사·급여와 재고 ERP를 한곳에서</h2></div></div>
            <div className="landing-workspace-rows">
              <div><Clock aria-hidden="true" /><div><h3>개인 업무</h3><p>근태·휴가·지출결의·업무보고</p></div></div>
              <div><FileText aria-hidden="true" /><div><h3>전자결재와 서류</h3><p>기안·공문·증명서 결재 및 PDF 보관</p></div></div>
              <div><Users aria-hidden="true" /><div><h3>인사·급여 운영</h3><p>조직·인사카드·4대보험 급여·17열 Excel 정정</p></div></div>
              <div><Boxes aria-hidden="true" /><div><h3>재고관리 ERP</h3><p>품목·입출고·거래명세표·미수금·월마감</p></div></div>
            </div>
            <div className="landing-workflow" aria-label="업무 처리 흐름"><span>신청·입출고</span><ArrowRight aria-hidden="true" /><span>결재·검증</span><ArrowRight aria-hidden="true" /><span>PDF·월마감</span></div>
          </Panel>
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
          <div className="landing-section-head"><div><p className="landing-eyebrow">CONNECTED HR &amp; ERP</p><h2 id="landing-features-title">하나의 플랫폼, 연결된 HR과 ERP 업무</h2><p>인사·급여와 재고·입출고·미수금 관리를 하나의 계정과 권한 체계로 통합합니다.</p></div></div>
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
