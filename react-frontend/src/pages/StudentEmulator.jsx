import DashboardLayout from '../components/DashboardLayout';

export default function StudentEmulator() {
  return (
    <DashboardLayout>
      <section style={{
        background: 'linear-gradient(135deg, #1e293b, #334155)',
        borderRadius: '1rem',
        padding: '2rem',
        marginBottom: '2rem',
        border: '1px solid #475569',
      }}>
        <p style={{ color: '#3b82f6', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.5rem' }}>
          8086 Emulator
        </p>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 700, marginBottom: '0.5rem' }}>Assembly Language Playground</h1>
        <p style={{ color: '#94a3b8' }}>
          Write, run, and debug 8086 assembly code directly in your browser.
        </p>
      </section>

      <section style={{
        background: '#1e293b',
        borderRadius: '0.75rem',
        padding: '2rem',
        border: '1px solid #334155',
        textAlign: 'center',
      }}>
        <p style={{ color: '#64748b', fontSize: '0.875rem', marginBottom: '1rem' }}>
          The emulator interface is being migrated to React. Use the original emulator in the meantime.
        </p>
        <a
          href="../public/emulator.html"
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'inline-block',
            padding: '0.75rem 1.5rem',
            background: 'linear-gradient(120deg, #3b82f6, #8b5cf6)',
            border: 'none',
            borderRadius: '0.5rem',
            color: 'white',
            fontWeight: 600,
            cursor: 'pointer',
            textDecoration: 'none',
          }}
        >
          Open Original Emulator
        </a>
      </section>
    </DashboardLayout>
  );
}