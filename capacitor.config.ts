import type { CapacitorConfig } from '@capacitor/cli'

// Appli Android : la même appli web, emballée. Construite par GitHub (voir .github/workflows/android.yml).
const config: CapacitorConfig = {
  appId: 'io.github.eddieag.zeni',
  appName: 'Zeni',
  webDir: 'dist',
  backgroundColor: '#0d0a1c',
  android: { backgroundColor: '#0d0a1c' },
  plugins: {
    // icônes de la barre d'état toujours claires (fond de l'appli sombre), même si le téléphone est en thème clair
    SystemBars: { style: 'DARK' },
    LocalNotifications: { smallIcon: 'ic_stat_zeni', iconColor: '#4dffb4' },
    // Connexion Google (sauvegarde Drive) : seul Google est embarqué
    SocialLogin: { providers: { google: true, facebook: false, apple: false, twitter: false }, logLevel: 1 },
  },
}

export default config
