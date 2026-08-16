import { useState } from 'react';
import Sidebar from './Sidebar';

export default function DashboardLayout({ children }) {
  const [collapsed, setCollapsed] = useState(true);

  return (
    <div style={{
      minHeight: '100vh',
      background: '#0f172a',
      fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
      color: '#f1f5f9',
    }}>
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
      <main style={{
        marginLeft: collapsed ? '76px' : '280px',
        padding: '2rem',
        maxWidth: '1200px',
        transition: 'margin-left 180ms ease',
      }}>
        {children}
      </main>
    </div>
  );
}