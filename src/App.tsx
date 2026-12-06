import { Navigate, Route, Routes } from 'react-router-dom';
import Customer from './pages/Customer';
import Confirmation from './pages/Confirmation';
import Admin from './pages/Admin';
import Receipt from './pages/Receipt';
import Unsubscribe from './pages/Unsubscribe';
import { Toaster } from './components/ui';

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Customer />} />
        <Route path="/bekraftelse" element={<Confirmation />} />
        <Route path="/admin" element={<Admin />} />
      <Route path="/kvitto/:token" element={<Receipt />} />
      <Route path="/avregistrera" element={<Unsubscribe />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </>
  );
}
