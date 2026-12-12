import type { CapacitorConfig } from '@capacitor/cli'

// Appli Android : la même appli web, emballée. Construite par GitHub (voir .github/workflows/android.yml).
const config: CapacitorConfig = {
  appId: 'io.github.eddieag.zeni',
  appName: 'Zeni',
  webDir: 'dist',
  backgroundColor: '#0d0a1c',
  android: { backgroundColor: '#0d0a1c' },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_zeni', iconColor: '#4dffb4' },
  },
}

export default config
