import { NavLink } from 'react-router'
import { useSession } from '../session'
import '../styles/guardian-flow.css'

export default function ApplicationReviewTabs() {
  const { access } = useSession()
  if (!access?.admin) return null
  const cls = ({ isActive }) => `btn btn--sm ${isActive ? 'btn--primary' : 'btn--ghost'}`
  return <nav className="application-review-sections" aria-label="报名审核子项目">
    <NavLink to="/admin/applications" end className={cls}>报名资料</NavLink>
    <NavLink to="/admin/applications/guardians" className={cls}>监护人确认</NavLink>
  </nav>
}
