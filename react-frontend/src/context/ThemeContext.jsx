import { createContext, useContext, useState, useEffect } from 'react';

const ThemeContext = createContext();

export function ThemeProvider({ children }) {
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('dashboardTheme');
    
    // Sync class immediately before first render
    if (saved === 'dark') {
      document.documentElement.classList.add('dark-mode');
      return true;
    } else {
      document.documentElement.classList.remove('dark-mode');
      localStorage.setItem('dashboardTheme', 'light');
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark-mode');
      localStorage.setItem('dashboardTheme', 'dark');
    } else {
      root.classList.remove('dark-mode');
      localStorage.setItem('dashboardTheme', 'light');
    }
  }, [isDark]);

  const toggleTheme = () => setIsDark(prev => !prev);

  return (
    <ThemeContext.Provider value={{ isDark, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}