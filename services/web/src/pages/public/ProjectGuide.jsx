import { useEventAvailability } from '../../lib/use-event-availability'
import { Link } from 'react-router'
import { Page } from '../../components/Shell'
import { useEffect, useState } from 'react'
import { LABELS, PLATFORMS, LIMITS, MAX_FILES, MAX_TECH, TRACKS } from '../../lib/project'
import { PolicyDialog } from '../../components/ConsentField'
import documents from '../../registration-terms.json'

const teamTerms = documents.terms.teamAuthorization
const sections=[['process','怎么提交'],
  ['materials','填写内容'],
  ['cover','封面与裁切'],
  ['files','附件要求'],
  ['readme','代码与 README'],
  ['after','提交后']]
const materialFields=[[LABELS.name,`必填 · ${LIMITS.name} 字以内`,'使用作品的正式名称。'],
  [LABELS.track,'必选一项',TRACKS.join('、')+'。'],
  [LABELS.platforms,'必选，可多选',PLATFORMS.join('、') + '。'],
  [LABELS.summary,`必填 · ${LIMITS.summary} 字以内`,'给谁用、解决什么问题、现在能做什么。展厅和社区案例使用同一份简介。'],
  [LABELS.technologies,`必填 · 1–${MAX_TECH} 个`,'单个标签限 60 字。填写主要框架、模型或开发工具。'],
  [LABELS.priorWork,`必填 · ${LIMITS.priorWork.toLocaleString()} 字以内`,'参赛前已有的代码、硬件和项目基础；没有可以写“从零开始”。'],
  [LABELS.onsiteWork,`必填 · ${LIMITS.onsiteWork.toLocaleString()} 字以内`,'活动期间实际完成的功能，尽量对应代码或演示。'],
  [LABELS.rdkPlan,`必填 · ${LIMITS.rdkPlan.toLocaleString()} 字以内`,'使用了哪些设备，运行了什么功能。'],
  [LABELS.aiNativePlan,`必填 · ${LIMITS.aiNativePlan.toLocaleString()} 字以内`,'AI 在作品中做了什么，如何触发，输入和输出是什么。'],
  [LABELS.source,'必填','支持公开 GitHub 仓库根地址、/tree/ 目录或 /blob/...md 文档地址。请去掉 .git 后缀。'],
  [LABELS.demo,'选填','可填写能直接打开的在线 Web 演示、控制台看板、在线文档或补充视频地址；纯硬件作品留空即可。'],
  [LABELS.video,'必填','请填写公开可访问的演示视频链接。'],
  [LABELS.cover,'必填','从已上传的图片中选择一张。'],
  ['项目附件',`必填 · 1–${MAX_FILES} 个文件`,'封面占一个名额，可附评测报告或材料包。']]
export default function ProjectGuide() {
 const { galleryOpen } = useEventAvailability()
 const [termsOpen, setTermsOpen] = useState(false)
 const fields = [...materialFields, [LABELS.consent, '必选', <>代表参赛团队阅读并同意<button type="button" className="consent-terms-link" aria-haspopup="dialog" onClick={() => setTermsOpen(true)}>《{teamTerms.shortTitle}》</button>。</>]]
 const [active, setActive] = useState('process')
 useEffect(() => {
   if (!window.IntersectionObserver) return
   const nodes = sections.map(([id]) => document.getElementById(id))
   const observer = new IntersectionObserver(() => {
     const current = nodes.filter(node => node.getBoundingClientRect().top <= window.innerHeight * 0.35).pop()
     setActive(current?.id || 'process')
   }, { rootMargin: '-34% 0px -65% 0px' })
   nodes.forEach(node => observer.observe(node))
   return () => observer.disconnect()
 }, [])
 return <Page wide className="submission-guide">
 <header className="exhibit-heading"><div><p className="exhibit-heading__event">Hackathon Platform</p><h1>作品提交指南</h1><p className="exhibit-heading__intro">每队一份作品，队长或队员均可填写和提交。简介用于展厅卡片，详细介绍直接读取 GitHub README。</p></div><div className="exhibit-heading__actions">{galleryOpen && <Link className="btn btn--ghost" to="/gallery">浏览作品展厅</Link>}<Link className="btn btn--primary" to="/project">前往提交作品</Link></div></header>
 <div className="guide-layout"><nav className="guide-nav" aria-label="指南目录">{sections.map(([id,label])=><a key={id} className={active === id ? 'is-active' : undefined} aria-current={active === id ? 'location' : undefined} href={'#'+id}>{label}</a>)}</nav><div className="guide-content">
 <section id="process"><h2>怎么提交</h2><ol className="guide-steps"><li><span>1</span><h3>整理作品</h3><p>填写简介与代码仓库，选择封面。详细介绍写在 README 中。</p></li><li><span>2</span><h3>检查预览</h3><p>核对展厅卡片、团队信息、附件和仓库校验结果。</p></li><li><span>3</span><h3>提交作品</h3><p>确认《团队作品展示与宣传授权协议》后提交。提交成功后，可在提交期内继续更新。</p></li></ol></section>
 <section id="materials"><h2>填写内容</h2><p className="guide-section-intro">简介、封面和链接用于展示；开发记录用于评审。</p><div className="guide-fields">{fields.map(([name,rule,help])=><div key={name}><h3>{name}</h3><span>{rule}</span><p>{help}</p></div>)}</div></section>
 <section id="cover"><h2>一张封面，两种展示</h2><p>推荐上传 1280 × 720 或更大尺寸的横图。卡片和详情横幅共用这张图，按屏幕大小居中裁切。</p><div className="guide-cover-demo"><div className="guide-cover-demo__source"><div className="guide-cover-demo__safe"><b>把作品主体放在这里</b><span>文字、Logo 与关键画面尽量靠中间</span></div><span className="guide-cover-demo__size">1280 × 720</span></div><div className="guide-cover-demo__examples"><div><span>展厅卡片</span><div className="guide-cover-demo__card">居中裁切 · 140px 高</div></div><div><span>详情横幅</span><div className="guide-cover-demo__banner">宽幅裁切 · 200–300px 高</div></div></div></div><p className="guide-tip">封面中的小字容易看不清，建议用真实作品或运行画面。</p></section>
 <section id="files"><h2>附件要求</h2><p>最多上传 {MAX_FILES} 个文件。封面必填，ZIP 选填。</p><div className="guide-file-types"><div><b>图片</b><span>PNG、JPEG、WebP</span><strong>≤ 5 MiB / 张</strong></div><div><b>文档</b><span>PDF</span><strong>≤ 10 MiB / 个</strong></div><div><b>材料包</b><span>ZIP，支持嵌套 ZIP</span><strong>≤ 50 MiB / 个</strong></div></div><p className="guide-tip">系统同时检查扩展名与真实文件头，仅修改后缀无法通过校验。代码放在 GitHub，项目说明可以写进 README。</p></section>
 <section id="readme"><h2>代码与 README</h2><p>仓库和根目录 README 须公开。源码公开可复现核心功能的部分即可。填写 GitHub 地址后会检查仓库是否公开、是否有 README，正式提交时还会再次检查。</p><ul><li>说明作品的用途、主要功能与完成情况。</li><li>写清楚安装、运行步骤及依赖环境。</li><li>提供运行图片、演示视频或评测结果。</li><li>列出团队分工，标明现场完成的部分。</li></ul><p>1 MiB 以内的 README 支持在线渲染，仓库内相对图片和链接会自动解析。提交页可以预览，作品详情与评委页面直接按 Markdown 渲染，无需跳转到 GitHub。</p></section>
 <section id="after"><h2>提交后</h2><div className="guide-after"><div><h3>团队与修改</h3><p>首次提交会永久锁定团队成员、团队信息和分工，请先与队友核对。提交期内可以继续更新作品；提交期结束或评审锁定后进入只读状态。</p></div><div><h3>公开展示</h3><p>展厅开放后，展示名称、封面、简介、分类、团队、开发平台、技术标签、代码、演示与视频链接，以及仓库 README。开发证据与评审附件供组织方和评委查看。</p></div></div></section>
 <footer className="guide-finish"><div><h2>提交你的作品</h2><p>打开提交页，先保存第一版草稿。</p></div><Link className="btn btn--primary" to="/project">开始填写</Link></footer>
 </div></div>
 {termsOpen && <PolicyDialog title={teamTerms.title} markdown={teamTerms.markdown} onClose={() => setTermsOpen(false)} />}
 </Page>}
