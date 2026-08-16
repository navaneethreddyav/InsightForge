import { Route, Routes } from 'react-router-dom';
import Layout from './Layout';
import NewReportPage from './pages/NewReportPage';
import JobStatusPage from './pages/JobStatusPage';
import ReportsListPage from './pages/ReportsListPage';

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<NewReportPage />} />
        <Route path="reports" element={<ReportsListPage />} />
        <Route path="reports/:jobId" element={<JobStatusPage />} />
      </Route>
    </Routes>
  );
}

export default App;
