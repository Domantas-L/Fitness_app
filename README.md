# FitQuest

Sporto iššūkių programa grupėms. Reikia Node.js 22 arba naujesnės.

## Paleidimas

```
npm install
npm start
```

Atidaryk http://localhost:3000. Duomenų bazė `FitQuest.db` sukuriama automatiškai.

Nustatymai aprašyti faile `.env.example`. Viešam serveriui reikia `SESSION_SECRET`,
`NODE_ENV=production` ir HTTPS: per paprastą HTTP prisijungimas tada neveiks.
