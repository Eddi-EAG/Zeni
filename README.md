# Zeni

Appli de budget perso, « épargne d’abord » : chaque jour, elle te dit combien tu peux encore dépenser.
Sombre, néon, pensée pour Android.

- **Appli web** : https://eddi-eag.github.io/Zeni/ (s’installe depuis Chrome : menu ⋮ → *Ajouter à l’écran d’accueil*)
- **Appli Android** : https://github.com/Eddi-EAG/Zeni/releases/latest/download/Zeni.apk

Les données restent sur le téléphone (IndexedDB). Rien n’est envoyé à un serveur.

## Développer

```sh
npm install
npm run dev          # http://localhost:5173
npm test             # tests des calculs (budget, import, bilan)
npm run build        # version web (GitHub Pages)
npm run build:native # version Android, puis : npx cap sync android
```

Chaque envoi sur `main` publie le site et construit l’APK (voir `.github/workflows`).
