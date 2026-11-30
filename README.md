# TTC450 Studio

Ontwerp, simuleer en frees met de TwoTrees TTC450, rechtstreeks vanuit je browser.

## Starten

```
npm install      # alleen de eerste keer
npm run dev
```

Open daarna http://localhost:5173 in **Chrome** of **Edge** (Web Serial werkt niet in Firefox of Safari).
Of dubbelklik op `start.bat`.

## Wat zit erin

1. **Ontwerp** – rechthoek, cirkel/ellips, lijn, polylijn, tekst (eigen lettertypes mogelijk), SVG-import (slepen of knop), schalen, draaien, spiegelen, uitlijnen, undo/redo.
2. **Bewerkingen** – graveren, profiel (buiten/binnen/op de lijn) met tabs en schuin insteken, uitkameren met eilanden, pikboren. Voeding, toerental en diepte per laag worden berekend uit materiaal + frees + spindel (80 W of 500 W). Controles voor beginners.
3. **Voorbeeld** – 3D-simulatie in eikenhout, afspelen/scrubben, G-code downloaden per frees.
4. **Machine** – verbinden via USB (GRBL op de MKS DLC32), joggen (ook met pijltjestoetsen), nulpunt, Z-sonde, omtrek aftasten, controlelijst, taak streamen met voortgang, pauze/hervat/STOP (ook Esc), voeding- en spindel-overrides, console met Nederlandse uitleg bij fouten en alarmen.
- **Instellingen** – machineprofiel, freesbibliotheek, calculator met uitleg.
- **Leren** – stappenplan eerste keer, begrippen, veiligheid, problemen oplossen, G-code basis, voorbeeldproject.

Projecten worden automatisch in de browser bewaard; met *Opslaan* download je een `.ttc450.json`.

## Online zetten op GitHub Pages

De USB-verbinding werkt ook online, omdat GitHub Pages HTTPS gebruikt (alleen Chrome of Edge op een computer).

1. Maak op GitHub een nieuwe repository, bv. `ttc450-studio`.
2. Push dit project naar de `main`-branch:
   ```
   git init -b main
   git add .
   git commit -m "TTC450 Studio"
   git remote add origin https://github.com/<jouw-naam>/ttc450-studio.git
   git push -u origin main
   ```
3. Op GitHub: **Settings → Pages → Source: GitHub Actions**.
4. De workflow in `.github/workflows/pages.yml` bouwt en publiceert de site bij elke push.
   Na een minuutje staat hij op `https://<jouw-naam>.github.io/ttc450-studio/`.

Het basispad wordt automatisch uit de naam van de repository gehaald.
