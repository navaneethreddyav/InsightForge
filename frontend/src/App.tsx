import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './Layout';
import NewReportPage from './pages/NewReportPage';
import JobStatusPage from './pages/JobStatusPage';
import { WorkspacePage, WorkspaceReportPage } from './pages/WorkspacePage';
import ReportsListPage from './pages/ReportsListPage';

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="w" element={<WorkspacePage />} />
        <Route path="w/:org/reports/:report/:version" element={<WorkspaceReportPage />} />
        <Route index element={import.meta.env.VITE_INSIGHTFORGE_WORKSPACE === 'true' ? <Navigate replace to="/w" /> : <NewReportPage />} />
        <Route path="reports" element={<ReportsListPage />} />
        <Route path="reports/:jobId" element={<JobStatusPage />} />
      </Route>
    </Routes>
  );
}

export default App;
