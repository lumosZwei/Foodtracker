# DeepSeek Flash und Pro im Vergleich (18.12.2026)

![Vergleich Flash und Pro](deepseek-vergleich.svg)

Getestet wurden 10 typische Texteingaben pro Modell mit `parseMealText` aus `server/src/ai.js`, also mit genau dem Prompt und den Einstellungen der App. Die Sollwerte sind grobe Schätzungen für übliche Portionen und keine Laborwerte. Die Kosten sind aus den Token-Zahlen und der [DeepSeek-Preisliste](https://api-docs.deepseek.com/quick_start/pricing) zur Hauptzeit berechnet.

| Eingabe | Soll kcal | Flash kcal | Pro kcal |
| --- | ---: | ---: | ---: |
| 2 Rühreier mit einem TL Butter und eine Scheibe Vollkornbrot | 400 | 301 | Fehler |
| 250 g Magerquark mit einer Banane | 290 | 273 | 272 |
| Ein Döner mit allem | 750 | 730 | Fehler |
| Haferflocken 60 g mit 200 ml Milch 1,5% | 315 | 316 | 316 |
| Große Portion Spaghetti Bolognese | 800 | 730 | Fehler |
| Ein Apfel und eine Handvoll Mandeln | 255 | 252 | 252 |
| Latte Macchiato groß | 170 | 230 | 210 |
| 150 g Hähnchenbrust gebraten mit 200 g Reis gekocht | 520 | 525 | 508 |
| Zwei Brötchen mit Salami und Käse | 600 | 540 | Fehler |
| Ein Snickers und eine Cola 0,5 l | 460 | 455 | Fehler |

| | Flash | Pro |
| --- | --- | --- |
| Gültige Antworten | 10 von 10 | 5 von 10 |
| Ø Antwortzeit | 2,5 s | 14,9 s |
| Ø Abweichung bei den Kalorien | 9 % | 7 % (nur die 5 gültigen) |
| Ø Output-Tokens | 450 | 962 |
| Kosten pro Eintrag | 0,066 Cent (US-Dollar) | 0,44 Cent (US-Dollar) |

Wo beide Modelle geantwortet haben, liegen die Werte praktisch gleich. Pro scheitert, weil es im Denkmodus fast das ganze Limit von `max_tokens: 1200` verbraucht und die JSON-Antwort dann abgeschnitten ist. Ein höheres Limit würde Pro noch langsamer und teurer machen. Fotos kann Pro außerdem nicht lesen.

Ergebnis: Die App nutzt `deepseek-flash`.
