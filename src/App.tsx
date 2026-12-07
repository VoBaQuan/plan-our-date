import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import './App.css'
import { AnimatePresence, motion } from "framer-motion";

import Home from './pages/home/Home'
import MainLayout from './layouts/MainLayout'
import Invite from './pages/invite/Invite';
import { InviteProvider } from './pages/invite/InviteContext';
import Gallery from './pages/gallery/Gallery';
import Album from './pages/gallery/Album';

// flip: lật 3D (trang chủ, invite). soft: mờ dần + trồi nhẹ lên (gallery, album).
const pageAnimations = {
  flip: {
    initial: { opacity: 0, rotateY: 90 },
    animate: { opacity: 1, rotateY: 0, transition: { duration: 0.6 } },
    exit: { opacity: 0, rotateY: -90, transition: { duration: 0.6 } },
  },
  soft: {
    initial: { opacity: 0, y: 24, scale: 0.985 },
    animate: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } },
    exit: { opacity: 0, y: -12, transition: { duration: 0.2, ease: 'easeIn' } },
  },
} as const;

const PageWrapper = ({ children, animation = 'flip' }: { children: React.ReactNode; animation?: keyof typeof pageAnimations }) => (
  <motion.div
    {...pageAnimations[animation]}
    style={{
      width: "100%",
      minHeight: "100%",
      display: "flex",
      flexDirection: "column"
    }}
  >
    {children}
  </motion.div>
);

const App = () => {

  const location = useLocation();
  const repoName = "/plan-our-date";

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route element={<MainLayout />}>
          <Route path="/" element={<Navigate to={repoName} replace />} />
          <Route path={repoName} element={<PageWrapper><Home /></PageWrapper>} />
          <Route
            path={`${repoName}/invite`}
            element={
              <PageWrapper>
                <InviteProvider>
                  <Invite />
                </InviteProvider>
              </PageWrapper>
            } />
          <Route path={`${repoName}/gallery`} element={<PageWrapper animation="soft"><Gallery /></PageWrapper>} />
          <Route path={`${repoName}/gallery/:slug`} element={<PageWrapper animation="soft"><Album /></PageWrapper>} />
        </Route>

        <Route path="*" element={<Navigate to={repoName} replace />} />
      </Routes>
    </AnimatePresence>
  )

}

export default App
