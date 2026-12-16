import './lib/registration-entry-capture'
import { MobileViewport } from './components/MobileViewport'
import GalleryGate from './components/GalleryGate'
import PageAnalytics from './components/PageAnalytics'
import { createBrowserRouter, createRoutesFromElements, Route, RouterProvider, Navigate } from 'react-router'
import { AdminHome, Home, Page, PublicLayout, RequireApproved, RequireConfirmed, RequireAuth, RequirePermission } from './components/Shell'
import { Empty, ToastProvider } from './components/ui'
import { SessionProvider } from './session'
import Login from './pages/Login'
import { PUBLIC_GUIDES_ENABLED } from './lib/config'
import Apply from './pages/Apply'
import Account from './pages/Account'
import MyApplication from './pages/MyApplication'
import Applications from './pages/admin/Applications'
import Guardians from './pages/admin/Guardians'
import Referrals from './pages/admin/Referrals'
import ApplicationDetail from './pages/admin/ApplicationDetail'
import CheckIn from './pages/admin/CheckIn'
import Settings from './pages/admin/Settings'
import TeamsProjects from './pages/admin/TeamsProjects'
import TeamDetail from './pages/admin/TeamDetail'
import Team from './pages/Team'
import Project from './pages/Project'
import Devices from './pages/Devices'
import Resources from './pages/Resources'
import ResourcesAdmin from './pages/admin/ResourcesAdmin'
import Materials from './pages/admin/Materials'
import AssetLabels from './pages/admin/AssetLabels'
import JudgingAdmin from './pages/admin/JudgingAdmin'
import Members from './pages/admin/Members'
import Traffic from './pages/admin/Traffic'
import Overview from './pages/admin/Overview'
import AcceptStaffInvite from './pages/AcceptStaffInvite'
import { JudgeProject, JudgeTasks } from './pages/judge/Judging'
import AcceptInvite from './pages/judge/AcceptInvite'
import Gallery from './pages/public/Gallery'
import ProjectGuide from './pages/public/ProjectGuide'
import ProjectDetail from './pages/public/ProjectDetail'
import Results from './pages/public/Results'

// A data router so in-page guards (unsaved judge scores) can intercept browser
// Back/Forward through useBlocker; the route tree is unchanged.
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<PageAnalytics />}>
      <Route index element={<Home />} />
      <Route path="login" element={<Login />} />
      <Route element={<PublicLayout />}>
        <Route element={<GalleryGate />}>
          <Route path="gallery" element={<Gallery />} />
          <Route path="gallery/:projectId" element={<ProjectDetail />} />
        </Route>
        {PUBLIC_GUIDES_ENABLED && <Route path="project/guide" element={<ProjectGuide />} />}
        <Route path="results" element={<Results />} />
      </Route>
      <Route element={<RequireAuth account />}>
        <Route path="account" element={<Account />} />
      </Route>
      <Route element={<RequireAuth judging />}>
        <Route path="judging" element={<JudgeTasks />} />
        <Route path="judging/:projectId" element={<JudgeProject />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route path="me" element={<MyApplication />} />
        <Route path="apply" element={<Apply />} />

        <Route path="judge-invite" element={<AcceptInvite />} />
        <Route path="staff-invite" element={<AcceptStaffInvite />} />
        <Route element={<RequireApproved />}>
          <Route path="team" element={<Team />} />
          <Route path="project" element={<Project />} />
          <Route element={<RequireConfirmed />}>
            <Route path="devices" element={<Devices />} />
            <Route path="resources" element={<Resources />} />
          </Route>
        </Route>
      </Route>
      <Route path="admin" element={<RequireAuth workspace />}>
        <Route index element={<AdminHome><Applications /></AdminHome>} />
        <Route element={<RequirePermission permission="review" />}>
        <Route path="traffic" element={<Traffic />} />
        <Route path="applications" element={<Applications />} />
        <Route path="applications/:id" element={<ApplicationDetail />} />
        </Route>
        <Route element={<RequirePermission permission="admin" />}>
        <Route path="applications/guardians" element={<Guardians />} />
        <Route path="guardians" element={<Navigate to="/admin/applications/guardians" replace />} />
        <Route path="referrals" element={<Referrals />} />
        <Route path="overview" element={<Overview />} />
        <Route path="teams" element={<TeamsProjects />} />
        <Route path="teams/:id" element={<TeamDetail />} />
        <Route path="judging" element={<JudgingAdmin />} />
        <Route path="members" element={<Members />} />
        <Route path="resources" element={<ResourcesAdmin />} />
        <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="materials" element={<RequirePermission permission="material"><Materials /></RequirePermission>} />
        <Route path="materials/labels" element={<RequirePermission permission="materialManage"><AssetLabels /></RequirePermission>} />
        <Route path="check-in" element={<RequirePermission permission="checkin"><CheckIn /></RequirePermission>} />
      </Route>
      <Route path="*" element={<Page><Empty mark="404" title="页面不存在"><a href={import.meta.env.BASE_URL}>返回首页</a></Empty></Page>} />
    </Route>,
  ),
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') },
)

export default function App() {
  return (
    <SessionProvider>
      <MobileViewport />
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </SessionProvider>
  )
}
